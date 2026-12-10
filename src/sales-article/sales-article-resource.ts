import { UnexpectedResponseError } from '../errors.js';
import { isGuid, toGuid } from '../guid.js';
import type { RestResponse } from '../rest/rest-client.js';
import { NotFoundError } from '../rest/rest-errors.js';
import { FILE_CONTENT_TYPES, type FileType, type RestFile, restFileFromResponse } from '../rest/rest-file.js';
import type { Twinfield } from '../twinfield.js';
import {
	type Culture,
	cultureFromJson,
	mergeSalesArticle,
	type SalesArticle,
	type SalesArticleChanges,
	type SalesArticleInput,
	salesArticleFromJson,
	salesArticleJson,
} from './sales-article.js';
import { SalesArticleSearch } from './sales-article-search.js';

const PATH = '/organisations/{organisationId}/companies/{companyId}/sales/articles';

/**
 * Sales articles of the company (REST API, Sales Articles): search, read, create, update and delete, import and
 * export as CSV or XLSX. Scope `readArticles`, and `writeArticles` to change them.
 *
 * ```ts
 * const articles = twinfield.company('1000').salesArticles;
 *
 * for await (const article of articles.search('Bike*')) console.log(article.code, article.name, article.netPrice);
 *
 * const created = await articles.create({ name: 'Bike', vatCodeId, code: 'BIKE', netPrice: '825' });
 * const updated = await articles.update(created.id, { netPrice: '799' });
 * await articles.delete(updated.id, updated.version);
 * ```
 *
 * These are not the articles of the classic invoicing module: a line of `twinfield.salesInvoices` refers to an
 * article and sub-article of `twinfield.articles` (XML web services), which is a separate list.
 *
 * @see https://api.accounting.twinfield.com/Api/swagger/ui/index#!/Sales32Articles
 */
export class SalesArticleResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** Sales articles, with filters, e.g. `search('Bike*').inCulture('nl-NL').get()`. */
	search(pattern = '*'): SalesArticleSearch {
		const search = new SalesArticleSearch(this.#twinfield, PATH, salesArticleFromJson);

		return pattern === '*' ? search : search.pattern(pattern);
	}

	/**
	 * @param id GUID of the article.
	 * @throws NotFoundError When the company has no article with this GUID.
	 */
	async get(id: string, signal?: AbortSignal): Promise<SalesArticle> {
		const response = await this.#twinfield.rest('GET', articlePath(id), { signal });

		return salesArticleFromJson(response.json(), await this.#twinfield.companyReference(signal));
	}

	/** The article, or `undefined` when the company has no article with this GUID. */
	async find(id: string, signal?: AbortSignal): Promise<SalesArticle | undefined> {
		try {
			return await this.get(id, signal);
		} catch (error) {
			if (error instanceof NotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * @throws TypeError When the input has an ID: use `update()` or `save()`.
	 * @throws ValidationError When Twinfield refuses the article, e.g. a code that is already in use (HTTP 422).
	 */
	async create(article: SalesArticleInput, signal?: AbortSignal): Promise<SalesArticle> {
		if (article.id !== undefined) {
			throw new TypeError('The sales article already has an ID: use update() or save().');
		}

		const response = await this.#twinfield.rest('POST', PATH, { body: salesArticleJson(article), signal });

		return this.#saved(response, undefined, signal);
	}

	/**
	 * Reads the article, applies the changes and saves it with the version it read.
	 *
	 * @throws NotFoundError When the company has no article with this GUID.
	 * @throws VersionConflictError When the article changed between the read and the save (HTTP 412).
	 * @throws ValidationError When Twinfield refuses the article.
	 */
	async update(id: string, changes: SalesArticleChanges, signal?: AbortSignal): Promise<SalesArticle> {
		return this.save(mergeSalesArticle(await this.get(id, signal), changes), signal);
	}

	/**
	 * Creates the article when the input has no ID, and otherwise saves all its fields over the article, with the
	 * version as optimistic lock (`If-Match`): start from `salesArticleInput(article)`.
	 *
	 * @throws TypeError When the input has an ID without version.
	 * @throws VersionConflictError When the article changed since you read it (HTTP 412).
	 * @throws ValidationError When Twinfield refuses the article.
	 */
	async save(article: SalesArticleInput, signal?: AbortSignal): Promise<SalesArticle> {
		if (article.id === undefined) {
			return this.create(article, signal);
		}

		const body = salesArticleJson(article);
		const response = await this.#twinfield.rest('PUT', articlePath(article.id), {
			body,
			headers: { 'If-Match': String(article.version) },
			signal,
		});

		return this.#saved(response, article.id, signal);
	}

	/**
	 * @param version The version you read; leave out to delete whatever the version (`If-Match: *`).
	 * @throws VersionConflictError When the article changed since you read it.
	 * @throws NotFoundError When the company has no article with this GUID.
	 */
	async delete(id: string, version?: number, signal?: AbortSignal): Promise<void> {
		await this.#twinfield.rest('DELETE', articlePath(id), {
			headers: { 'If-Match': version === undefined ? '*' : String(version) },
			signal,
		});
	}

	/** The cultures articles can have a name in, for `translations`. */
	async cultures(signal?: AbortSignal): Promise<Culture[]> {
		const path = '/organisations/{organisationId}/companies/{companyId}/sales/articlecultures';

		return (await this.#twinfield.rest('GET', path, { signal })).jsonList().map(cultureFromJson);
	}

	/** All articles as a CSV or XLSX file, with the columns of `import()`. */
	async export(fileType: FileType = 'csv', signal?: AbortSignal): Promise<RestFile> {
		const response = await this.#twinfield.rest('GET', `${PATH}/export`, { query: { fileType }, signal });

		return restFileFromResponse(response, `articles.${fileType}`);
	}

	/**
	 * Creates or updates articles from a CSV or XLSX file with the columns of `export()`: `Name`, `Code`,
	 * `NetPrice`, `GrossPrice`, `VatCode`, `RevenueTypeCode`, `CostCenterCode` and `ArticleId` (empty for a new
	 * article).
	 *
	 * @returns The result per row, as Twinfield returns it.
	 * @throws ValidationError When Twinfield refuses the file.
	 */
	async import(
		contents: string | Uint8Array,
		fileType: FileType = 'csv',
		signal?: AbortSignal,
	): Promise<Readonly<Record<string, unknown>>[]> {
		const form = new FormData();

		form.append(
			'file',
			new Blob([contents as BlobPart], { type: FILE_CONTENT_TYPES[fileType] }),
			`articles.${fileType}`,
		);

		const response = await this.#twinfield.rest('POST', `${PATH}/import`, { body: form, signal });

		return response.jsonList().map((row) => row.toJSON());
	}

	/** The saved article from the response; without a body, read by its ID (the `Id` header of a created one). */
	async #saved(response: RestResponse, id: string | undefined, signal?: AbortSignal): Promise<SalesArticle> {
		if (response.text().trim() !== '') {
			return salesArticleFromJson(response.json(), await this.#twinfield.companyReference(signal));
		}

		const savedId = id ?? response.headers.get('Id') ?? '';

		if (!isGuid(savedId)) {
			throw new UnexpectedResponseError(
				`Twinfield saved the sales article (HTTP ${response.status}) but sent no article and no Id header.`,
			);
		}

		return this.get(savedId, signal);
	}
}

function articlePath(id: string): string {
	return `${PATH}/${toGuid(id, 'Sales article ID')}`;
}
