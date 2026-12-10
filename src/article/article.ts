import { UnexpectedResponseError } from '../errors.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { NamedReference } from '../office/office.js';
import type { CompanyReference } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import type { PerformanceType } from '../transaction/transaction.js';
import { checkMaxLength, checkVatCode, toAmount } from '../values.js';

/** Status of an article. Twinfield hides an article instead of deleting it when an invoice uses it. */
export type ArticleStatus = 'active' | 'deleted' | 'hidden';

/**
 * Type of an article, "special item" in Twinfield: `normal` (none), `discount` (its price is subtracted) or `premium`
 * (its price is added), as an amount or a percentage.
 */
export type ArticleType = 'normal' | 'discount' | 'premium';

export type SubArticleStatus = 'active' | 'deleted';

/** Finder option `vat` of an article search: articles with prices including or excluding VAT. */
export type ArticleVat = 'inclusive' | 'exclusive';

/** A sub-article: the variant an invoice line refers to, with its own price and revenue account. */
export interface SubArticle {
	/** `null` for the only sub-article of an article, which may have no code. */
	readonly code: string | null;
	readonly name: string;
	/** `null` when not set. */
	readonly shortName: string | null;
	/** The number of units of the article per quantity. */
	readonly units: number;
	/** Price excluding VAT, e.g. `'750.00'`; for a discount or premium with a percentage, the percentage. */
	readonly unitPriceExcl: string;
	/** Price including VAT; for a discount or premium with a percentage, the percentage. */
	readonly unitPriceInc: string;
	/** The general ledger account the revenue is booked on (`freetext1`), with its name. */
	readonly generalLedgerAccount: NamedReference;
	/** `freetext2`; `null` when not set. */
	readonly costCenter: NamedReference | null;
	/** `null` when not set. */
	readonly freeText3: string | null;
	readonly status: SubArticleStatus;
	/** An invoice uses the sub-article: Twinfield keeps it when you delete it. */
	readonly inUse: boolean;
}

/**
 * An article (item) of the classic invoicing module: what a sales invoice line refers to, with one of its
 * sub-articles. The article has the settings (VAT code, units, what may be changed on the invoice), the sub-articles
 * the prices and revenue accounts. Not the sales articles of the REST API.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/articles/
 */
export interface Article {
	readonly company: CompanyReference;
	readonly code: string;
	readonly status: ArticleStatus;
	readonly type: ArticleType;
	readonly name: string;
	readonly shortName: string | null;
	/** Name of one unit, e.g. `Piece`; `null` when not set. */
	readonly unitNameSingular: string | null;
	/** Name of several units, e.g. `Pieces`; `null` when not set. */
	readonly unitNamePlural: string | null;
	/** Default VAT code; `null` when not set, e.g. for a discount. */
	readonly vatCode: string | null;
	/** The VAT code may be changed on the invoice line. */
	readonly allowChangeVatCode: boolean;
	/** Performance type for ICT VAT codes; `null` when not set. */
	readonly performanceType: PerformanceType | null;
	/** `null` when Twinfield leaves it out, which it does for discounts and premiums. */
	readonly allowChangePerformanceType: boolean | null;
	/** The price of a discount or premium is a percentage instead of an amount. */
	readonly percentage: boolean;
	readonly allowDiscountOrPremium: boolean;
	readonly allowChangeUnitPrice: boolean;
	/** The quantity on the invoice line may have decimals. */
	readonly allowDecimalQuantity: boolean;
	/** In the order of Twinfield, deleted ones included; at least one. */
	readonly subArticles: readonly SubArticle[];
}

/** An article in search results: code and name. */
export type ArticleSummary = CodeNameSummary;

/** A sub-article in the Finder (`SAR`): code and name. */
export interface SubArticleSummary {
	readonly company: CompanyReference;
	readonly articleCode: string;
	/** `null` for the only sub-article of an article, which may have no code. */
	readonly code: string | null;
	readonly name: string;
}

/** A sub-article to save. Set the price excluding or including VAT; Twinfield calculates the other. */
export interface SubArticleInput {
	/** 1 to 16 characters, e.g. `BIKE.L`; leave out only for an article with one sub-article. */
	readonly code?: string | null | undefined;
	/** At most 80 characters. */
	readonly name: string;
	readonly shortName?: string | null | undefined;
	/** Default 1. */
	readonly units?: number | undefined;
	/** E.g. `'750.00'`. */
	readonly unitPriceExcl?: string | null | undefined;
	readonly unitPriceInc?: string | null | undefined;
	/** Code of the general ledger account for the revenue. */
	readonly generalLedgerAccount: string;
	readonly costCenter?: string | null | undefined;
	/** At most 40 characters. */
	readonly freeText3?: string | null | undefined;
	/**
	 * Leave out for an ordinary line. `deleted` deletes a saved sub-article, `active` recovers a deleted one. `update()`
	 * and `articleInput()` set it for you.
	 */
	readonly status?: SubArticleStatus | undefined;
}

/**
 * An article to create or save. Settings you leave out (the `allow…` ones, `percentage` and `performanceType`) are
 * not sent, so Twinfield keeps its defaults; the names and VAT code are sent empty, which clears them.
 */
export interface ArticleInput {
	/** 1 to 16 characters. */
	readonly code: string;
	/** Default `normal`. */
	readonly type?: ArticleType | undefined;
	/** At most 40 characters. */
	readonly name: string;
	readonly shortName?: string | null | undefined;
	readonly unitNameSingular?: string | null | undefined;
	readonly unitNamePlural?: string | null | undefined;
	readonly vatCode?: string | null | undefined;
	readonly allowChangeVatCode?: boolean | undefined;
	readonly performanceType?: PerformanceType | undefined;
	readonly allowChangePerformanceType?: boolean | undefined;
	/** Only for a discount or premium. */
	readonly percentage?: boolean | undefined;
	readonly allowDiscountOrPremium?: boolean | undefined;
	readonly allowChangeUnitPrice?: boolean | undefined;
	readonly allowDecimalQuantity?: boolean | undefined;
	/** At least one that is not deleted; with several, each needs a code. */
	readonly subArticles: readonly SubArticleInput[];
}

/**
 * Changes to an article for `update()`. A value you leave out keeps its current value. `subArticles` adds sub-articles
 * or replaces the one with the same code (recovering a deleted one); `removeSubArticles` deletes them by code (`null`
 * for the one without code).
 */
export type ArticleChanges = {
	readonly [K in Exclude<keyof ArticleInput, 'code' | 'type' | 'subArticles'>]?: ArticleInput[K];
} & {
	readonly subArticles?: readonly SubArticleInput[] | undefined;
	readonly removeSubArticles?: readonly (string | null)[] | undefined;
};

/** The sub-article with this code (`null` for the one without code), or `undefined`. */
export function subArticleOf(article: Article, code: string | null): SubArticle | undefined {
	return article.subArticles.find((subArticle) => subArticle.code === code);
}

/** The sub-articles that are not deleted. */
export function activeSubArticles(article: Article): SubArticle[] {
	return article.subArticles.filter((subArticle) => subArticle.status === 'active');
}

/** The input with all values and sub-articles of an article you read; deleted sub-articles stay deleted. */
export function articleInput(article: Article): ArticleInput {
	return {
		code: article.code,
		type: article.type,
		name: article.name,
		shortName: article.shortName,
		unitNameSingular: article.unitNameSingular,
		unitNamePlural: article.unitNamePlural,
		vatCode: article.vatCode,
		allowChangeVatCode: article.allowChangeVatCode,
		...(article.performanceType === null ? {} : { performanceType: article.performanceType }),
		...(article.allowChangePerformanceType === null
			? {}
			: { allowChangePerformanceType: article.allowChangePerformanceType }),
		percentage: article.percentage,
		allowDiscountOrPremium: article.allowDiscountOrPremium,
		allowChangeUnitPrice: article.allowChangeUnitPrice,
		allowDecimalQuantity: article.allowDecimalQuantity,
		subArticles: article.subArticles.map(subArticleInput),
	};
}

/** The input of a sub-article you read, with both prices. */
export function subArticleInput(subArticle: SubArticle): SubArticleInput {
	return {
		code: subArticle.code,
		name: subArticle.name,
		shortName: subArticle.shortName,
		units: subArticle.units,
		unitPriceExcl: subArticle.unitPriceExcl,
		unitPriceInc: subArticle.unitPriceInc,
		generalLedgerAccount: subArticle.generalLedgerAccount.code,
		costCenter: subArticle.costCenter?.code ?? null,
		freeText3: subArticle.freeText3,
		...(subArticle.status === 'deleted' ? { status: 'deleted' as const } : {}),
	};
}

/**
 * The input with the changes.
 *
 * @throws TypeError When a sub-article to remove does not exist.
 * @internal
 */
export function mergeArticle(current: Article, changes: ArticleChanges): ArticleInput {
	const { subArticles: added = [], removeSubArticles: removed = [], ...header } = changes;
	const input = articleInput(current);
	const lines = new Map<string, SubArticleInput>(input.subArticles.map((line) => [line.code ?? '', line]));
	const saved = new Set(lines.keys());

	for (const subArticle of added) {
		const key = subArticle.code ?? '';
		// Twinfield recovers a deleted sub-article with the status active.
		const recovered = lines.get(key)?.status === 'deleted';
		const { status: _, ...line } = subArticle;

		lines.set(key, recovered ? { ...line, status: 'active' } : line);
	}

	for (const code of removed) {
		const key = code ?? '';
		const line = lines.get(key);

		if (line === undefined) {
			throw new TypeError(`Article ${current.code} has no sub-article ${code ?? 'without code'}.`);
		}

		// A sub-article that is not saved yet: leaving it out is enough.
		if (saved.has(key)) {
			lines.set(key, { ...line, status: 'deleted' });
		} else {
			lines.delete(key);
		}
	}

	const merged: Record<string, unknown> = { ...input };

	for (const [key, value] of Object.entries(header)) {
		if (value !== undefined) {
			merged[key] = value;
		}
	}

	return { ...(merged as unknown as ArticleInput), subArticles: [...lines.values()] };
}

/**
 * The `<article>` request to save an article in a company.
 *
 * @throws TypeError When a value is invalid, e.g. no sub-articles, or several of which one has no code.
 * @throws RangeError When the units of a sub-article are below 1.
 * @internal
 */
export function articleXml(article: ArticleInput, company: string): XmlFragment {
	const type = article.type ?? 'normal';

	checkLength('Article code', article.code, 16);

	if (article.name === '') {
		throw new TypeError('Article name must not be empty.');
	}

	checkMaxLength('Article name', article.name, 40);
	checkMaxLength('Article short name', article.shortName ?? '', 20);
	checkMaxLength('Article unit name (singular)', article.unitNameSingular ?? '', 20);
	checkMaxLength('Article unit name (plural)', article.unitNamePlural ?? '', 20);

	if (article.vatCode !== undefined && article.vatCode !== null && article.vatCode !== '') {
		checkVatCode(article.vatCode);
	}

	if (article.percentage === true && type === 'normal') {
		throw new TypeError(`Article ${article.code}: only a discount or premium can be a percentage.`);
	}

	const kept = article.subArticles.filter((line) => line.status !== 'deleted');

	if (kept.length === 0) {
		throw new TypeError(`Article ${article.code} needs at least one sub-article.`);
	}

	if (kept.length > 1 && kept.some((line) => (line.code ?? '') === '')) {
		throw new TypeError(`Article ${article.code} has several sub-articles: each of them needs a code.`);
	}

	const codes = article.subArticles.map((line) => line.code ?? '');
	const twice = codes.find((code, index) => codes.indexOf(code) !== index);

	if (twice !== undefined) {
		throw new TypeError(`Article ${article.code} has sub-article ${twice || 'without code'} twice.`);
	}

	return element(
		'article',
		element(
			'header',
			element('office', company),
			element('code', article.code),
			element('type', type),
			element('name', article.name),
			// Empty elements clear the value, as Twinfield returns them.
			element('shortname', article.shortName ?? ''),
			element('unitnamesingular', article.unitNameSingular ?? ''),
			element('unitnameplural', article.unitNamePlural ?? ''),
			element('vatcode', article.vatCode ?? ''),
			// The settings are only sent when set, so Twinfield keeps its defaults for the others.
			bool('allowchangevatcode', article.allowChangeVatCode),
			article.performanceType === undefined ? undefined : element('performancetype', article.performanceType),
			bool('allowchangeperformancetype', article.allowChangePerformanceType),
			bool('percentage', article.percentage),
			bool('allowdiscountorpremium', article.allowDiscountOrPremium),
			bool('allowchangeunitsprice', article.allowChangeUnitPrice),
			bool('allowdecimalquantity', article.allowDecimalQuantity),
		),
		element('lines', ...article.subArticles.map(subArticleXml)),
	);
}

function subArticleXml(line: SubArticleInput): XmlFragment {
	if ((line.code ?? null) !== null) {
		checkLength('Sub-article code', line.code ?? '', 16);
	}

	if (line.name === '') {
		throw new TypeError('Sub-article name must not be empty.');
	}

	checkMaxLength('Sub-article name', line.name, 80);
	checkMaxLength('Sub-article short name', line.shortName ?? '', 20);

	const units = line.units ?? 1;

	if (!Number.isSafeInteger(units) || units < 1) {
		throw new RangeError(`Sub-article units must be 1 or more, ${units} given.`);
	}

	if (line.generalLedgerAccount === '') {
		throw new TypeError('Sub-article general ledger account must not be empty.');
	}

	checkMaxLength('Sub-article general ledger account', line.generalLedgerAccount, 16);
	checkMaxLength('Sub-article cost center', line.costCenter ?? '', 16);
	checkMaxLength('Sub-article free text 3', line.freeText3 ?? '', 40);

	return elementWithAttributes(
		'line',
		line.status === undefined ? {} : { status: line.status },
		element('unitspriceexcl', price(line.unitPriceExcl)),
		element('unitspriceinc', price(line.unitPriceInc)),
		element('units', String(units)),
		element('name', line.name),
		element('shortname', line.shortName ?? ''),
		element('subcode', line.code ?? ''),
		element('freetext1', line.generalLedgerAccount),
		element('freetext2', line.costCenter ?? ''),
		element('freetext3', line.freeText3 ?? ''),
	);
}

function price(value: string | null | undefined): string {
	return value === undefined || value === null ? '' : toAmount(value);
}

function bool(name: string, value: boolean | undefined): XmlFragment | undefined {
	return value === undefined ? undefined : element(name, String(value));
}

/** Article and sub-article codes are not limited to A-Z, 0-9, _, - and + (`BIKE.L`), so only the length is checked. */
function checkLength(what: string, code: string, max: number): void {
	if (code === '') {
		throw new TypeError(`${what} must be 1 to ${max} characters, "${code}" given.`);
	}

	checkMaxLength(what, code, max);
}

/**
 * From the `<article>` element of a read response.
 *
 * @internal
 */
export function articleFromXml(article: XmlReader, company: CompanyReference): Article {
	const header = article.child('header');
	const subArticles = article.child('lines').list('line').map(subArticleFromXml);

	if (subArticles.length === 0) {
		throw new UnexpectedResponseError(`${article.path}/lines has no sub-articles.`);
	}

	// Twinfield leaves the performance type elements out for discounts and premiums.
	const performanceType = header.nullableChild('performancetype');
	const allowChangePerformanceType = header.nullableChild('allowchangeperformancetype');

	return {
		company,
		code: header.string('code'),
		status: articleStatusFromXml(header),
		type: header.enum('type', ['normal', 'discount', 'premium']),
		name: header.string('name'),
		shortName: header.nullableString('shortname'),
		unitNameSingular: header.nullableString('unitnamesingular'),
		unitNamePlural: header.nullableString('unitnameplural'),
		vatCode: header.nullableString('vatcode'),
		allowChangeVatCode: header.bool('allowchangevatcode'),
		performanceType: performanceType === null ? null : header.nullableEnum('performancetype', ['services', 'goods']),
		allowChangePerformanceType: allowChangePerformanceType === null ? null : header.bool('allowchangeperformancetype'),
		percentage: header.bool('percentage'),
		allowDiscountOrPremium: header.bool('allowdiscountorpremium'),
		allowChangeUnitPrice: header.bool('allowchangeunitsprice'),
		allowDecimalQuantity: header.bool('allowdecimalquantity'),
		subArticles,
	};
}

/**
 * `article/header/@status`.
 *
 * @internal
 */
export function articleStatusFromXml(header: XmlReader): ArticleStatus {
	const status = header.enumAttribute('status', ['active', 'deleted', 'hide']);

	return status === 'hide' ? 'hidden' : status;
}

function subArticleFromXml(line: XmlReader): SubArticle {
	const costCenter = line.child('freetext2');

	return {
		code: line.nullableString('subcode'),
		name: line.string('name'),
		shortName: line.nullableString('shortname'),
		units: line.int('units'),
		unitPriceExcl: line.amount('unitspriceexcl'),
		unitPriceInc: line.amount('unitspriceinc'),
		generalLedgerAccount: namedReference(line.child('freetext1')),
		costCenter: costCenter.text() === '' ? null : namedReference(costCenter),
		freeText3: line.nullableString('freetext3'),
		status: line.enumAttribute('status', ['active', 'deleted']),
		inUse: line.boolAttribute('inuse'),
	};
}

/** `<freetext1 name="Bike lady" shortname="" dimensiontype="PNL">8050</freetext1>`. */
function namedReference(element: XmlReader): NamedReference {
	if (element.text() === '') {
		throw element.invalid('a code');
	}

	const name = element.hasAttribute('name') ? element.attribute('name') : '';
	const shortName = element.hasAttribute('shortname') ? element.attribute('shortname') : '';

	return { code: element.text(), name: name === '' ? null : name, shortName: shortName === '' ? null : shortName };
}
