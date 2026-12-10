import { CompanyError } from '../company-error.js';
import type { DeleteResult } from '../dimension/dimension.js';
import { UnexpectedResponseError } from '../errors.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { ProcessXmlError } from '../process-xml/process-xml.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	type Article,
	type ArticleChanges,
	type ArticleInput,
	type ArticleStatus,
	type ArticleSummary,
	articleFromXml,
	articleStatusFromXml,
	articleXml,
	mergeArticle,
	type SubArticleSummary,
} from './article.js';
import { ArticleAlreadyExistsError, ArticleNotFoundError } from './article-errors.js';

/**
 * Articles (items) of the classic invoicing module, with their sub-articles. A sales invoice line refers to an
 * article and one of its sub-articles: the article has the VAT code and what may be changed on the invoice, the
 * sub-article the price and the revenue account.
 *
 * ```ts
 * const articles = twinfield.company('1000').articles;
 *
 * for await (const summary of articles.search('BIKE*')) console.log(summary.code, summary.name);
 *
 * const bike = await articles.get('BIKE');
 * await articles.create({
 *   code: 'BIKE',
 *   name: 'Bike summer edition',
 *   vatCode: 'VH',
 *   subArticles: [{ code: 'BIKE.L', name: "Lady's bike", generalLedgerAccount: '8050', unitPriceExcl: '750.00' }],
 * });
 * await articles.update('BIKE', { subArticles: [{ ...subArticleInput(lady), unitPriceExcl: '799.00', unitPriceInc: null }] });
 * await articles.delete('BIKE'); // 'deleted', or 'hidden' when an invoice uses it
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/articles/
 */
export class ArticleResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * Articles by code and name, e.g. `search('BIKE*').articleVat('exclusive').get()`. Finder type `ART`.
	 */
	search(pattern = '*'): CodeNameSearch<ArticleSummary> {
		const query = this.#twinfield.finder(FinderType.Articles).pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('article'));
	}

	/**
	 * Code and name of the sub-articles of an article (Finder type `SAR`), e.g. to fill a list for an invoice line.
	 * Empty when the article does not exist: the Finder gives no error then.
	 */
	async subArticles(articleCode: string, signal?: AbortSignal): Promise<SubArticleSummary[]> {
		const query = this.#twinfield.finder(FinderType.SubItems).option('article', articleCode);
		const company = await query.companyReference(signal);
		const subArticles: SubArticleSummary[] = [];

		for await (const row of query.all(signal)) {
			const [code, name = ''] = row;

			if (code === undefined || name === '') {
				throw new UnexpectedResponseError(
					`Finder sub-article row ${subArticles.length} of article ${articleCode} has no code column or no name: ${JSON.stringify(row)}.`,
				);
			}

			// An empty code is valid: the only sub-article of an article may have none.
			subArticles.push({ company, articleCode, code: code === '' ? null : code, name });
		}

		return subArticles;
	}

	/** @throws ArticleNotFoundError When there is no article with this code. */
	async get(code: string, signal?: AbortSignal): Promise<Article> {
		const company = this.#companyCode();
		const request = element('read', element('type', 'article'), element('office', company), element('code', code));

		return articleFromXml(await this.#send(request, code, signal), await this.#twinfield.companyReference(signal));
	}

	/** The article, or `undefined` when there is no article with this code. */
	async find(code: string, signal?: AbortSignal): Promise<Article | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof ArticleNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates an article. Reads first, so an existing one is never overwritten.
	 *
	 * @throws ArticleAlreadyExistsError When the code is already in use.
	 */
	async create(article: ArticleInput, signal?: AbortSignal): Promise<Article> {
		articleXml(article, this.#companyCode());

		if ((await this.find(article.code, signal)) !== undefined) {
			throw new ArticleAlreadyExistsError(article.code);
		}

		return this.save(article, signal);
	}

	/**
	 * Changes an article. Reads first: a value you leave out keeps its current value, and the sub-articles you leave
	 * out are kept.
	 *
	 * @throws ArticleNotFoundError When there is no article with this code.
	 */
	async update(code: string, changes: ArticleChanges, signal?: AbortSignal): Promise<Article> {
		return this.save(mergeArticle(await this.get(code, signal), changes), signal);
	}

	/**
	 * Creates the article, or replaces it when the code exists (no existence check). Reads it back afterwards, so you
	 * always get the complete article.
	 */
	async save(article: ArticleInput, signal?: AbortSignal): Promise<Article> {
		await this.#twinfield.processXml(articleXml(article, this.#companyCode()), signal);

		return this.get(article.code, signal);
	}

	/**
	 * Deletes the article. When an invoice uses it, Twinfield hides it instead.
	 *
	 * @throws ArticleNotFoundError When there is no article with this code.
	 */
	async delete(code: string, signal?: AbortSignal): Promise<DeleteResult> {
		const status = await this.#changeStatus(code, 'deleted', signal);

		if (status === 'active') {
			throw new UnexpectedResponseError(`Article ${code} is still active after deleting it.`);
		}

		return status;
	}

	/**
	 * Makes a deleted or hidden article active again.
	 *
	 * @throws ArticleNotFoundError When there is no article with this code.
	 */
	async activate(code: string, signal?: AbortSignal): Promise<void> {
		await this.#changeStatus(code, 'active', signal);
	}

	async #changeStatus(code: string, status: 'active' | 'deleted', signal?: AbortSignal): Promise<ArticleStatus> {
		// An `<article>` request creates an article that does not exist, so check first.
		await this.get(code, signal);

		const request = element(
			'article',
			elementWithAttributes('header', { status }, element('office', this.#companyCode()), element('code', code)),
		);
		const result = await this.#twinfield.processXml(request, signal);

		return articleStatusFromXml(result.reader().child('header'));
	}

	async #send(request: XmlFragment, code: string, signal?: AbortSignal): Promise<XmlReader> {
		try {
			return (await this.#twinfield.processXml(request, signal)).reader();
		} catch (error) {
			if (error instanceof ProcessXmlError) {
				throw ArticleNotFoundError.fromProcessXml(error, code) ?? error;
			}

			throw error;
		}
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Articles belong to a company: use company('1000') first.");
		}

		return code;
	}
}
