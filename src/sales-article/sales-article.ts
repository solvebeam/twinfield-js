import { toGuid } from '../guid.js';
import type { CompanyReference } from '../organisation.js';
import { type JsonBody, jsonNumber } from '../rest/json-body.js';
import type { JsonReader } from '../rest/json-reader.js';
import { toUnitPrice } from '../values.js';

/**
 * A sales article (REST API, Sales Articles): a product or service with a price, VAT code and revenue account.
 * Prices have four decimals.
 *
 * Not an article of the classic invoicing module: those are `twinfield.articles` (XML web services), which the
 * lines of sales invoices use.
 */
export interface SalesArticle {
	readonly company: CompanyReference;
	/** GUID of the article. */
	readonly id: string;
	readonly name: string;
	/** `null` when the article has none: Twinfield allows that. */
	readonly code: string | null;
	/** Price without VAT, with four decimals, e.g. `'825.0000'`. */
	readonly netPrice: string;
	/** Price with VAT, with four decimals. */
	readonly grossPrice: string;
	/** GUID of the VAT code: `twinfield.vatCodes.getDetails(article.vatCodeId)`. */
	readonly vatCodeId: string;
	/** GUID of the revenue type (revenue account). */
	readonly revenueTypeId: string;
	/** GUID of the cost center; `null` when not set. */
	readonly costCenterId: string | null;
	/** Name per culture, e.g. `{ 'en-GB': 'Bike' }`. */
	readonly translations: Readonly<Record<string, string>>;
	/** Version for the optimistic lock: `update()` and `save()` send it, and fail when the article changed. */
	readonly version: number;
}

/**
 * A sales article to create, or with `id` and `version` to save over an existing one. Set the net or the gross
 * price, not both: Twinfield calculates the other with the VAT code.
 */
export interface SalesArticleInput {
	/** GUID of the article to save over; leave out to create one. */
	readonly id?: string | undefined;
	/** The version you read, with `id`: Twinfield refuses the save when the article changed since. */
	readonly version?: number | undefined;
	readonly name: string;
	/** GUID of the VAT code, from `twinfield.vatCodes.searchDetails()`. */
	readonly vatCodeId: string;
	/** `null` or `''` for none. */
	readonly code?: string | null | undefined;
	/** Price without VAT, at most four decimals, e.g. `'825'`. */
	readonly netPrice?: string | null | undefined;
	/** Price with VAT, at most four decimals. */
	readonly grossPrice?: string | null | undefined;
	/** GUID; leave out for the default of the company settings. */
	readonly revenueTypeId?: string | null | undefined;
	/** GUID of the cost center. */
	readonly costCenterId?: string | null | undefined;
	/** Name per culture, e.g. `{ 'en-GB': 'Bike' }`; see `salesArticles.cultures()`. */
	readonly translations?: Readonly<Record<string, string>> | undefined;
}

/**
 * Changes to a sales article: leave a field out to keep it, `null` clears it. A net price replaces the gross price
 * and the other way around.
 */
export type SalesArticleChanges = Partial<Omit<SalesArticleInput, 'id' | 'version' | 'name' | 'vatCodeId'>> & {
	readonly name?: string | undefined;
	readonly vatCodeId?: string | undefined;
};

/** A culture (language) sales articles can have a name in. */
export interface Culture {
	/** E.g. `nl-NL`. */
	readonly code: string;
	/** Name of the culture in its own language, e.g. `Nederlands (Nederland)`. */
	readonly name: string;
}

/** Which names of a sales article the search pattern matches: any translation, or the one of `inCulture()`. */
export type SearchScope = 'anyTranslation' | 'firstAvailableTranslation';

/**
 * The input to save over an article, with its current values, ID and version (PHP's `edit()`). It has the net
 * price: set `netPrice: null` to give a gross price instead.
 */
export function salesArticleInput(article: SalesArticle): SalesArticleInput {
	return {
		id: article.id,
		version: article.version,
		name: article.name,
		vatCodeId: article.vatCodeId,
		code: article.code,
		netPrice: article.netPrice,
		revenueTypeId: article.revenueTypeId,
		costCenterId: article.costCenterId,
		translations: article.translations,
	};
}

/** @internal The article with the changes, with its ID and version. */
export function mergeSalesArticle(article: SalesArticle, changes: SalesArticleChanges): SalesArticleInput {
	const current = salesArticleInput(article);
	const price =
		changes.grossPrice !== undefined && changes.grossPrice !== null
			? { netPrice: null, grossPrice: changes.grossPrice }
			: { netPrice: changes.netPrice === undefined ? current.netPrice : changes.netPrice, grossPrice: null };

	return {
		...current,
		...Object.fromEntries(Object.entries(changes).filter(([, value]) => value !== undefined)),
		...price,
	};
}

/**
 * @internal The JSON body of an input.
 *
 * @throws TypeError For an empty name, both prices, an invalid price, GUID or culture.
 */
export function salesArticleJson(article: SalesArticleInput): JsonBody {
	if (article.name === '') {
		throw new TypeError('Sales article name must not be empty.');
	}

	if (isSet(article.netPrice) && isSet(article.grossPrice)) {
		throw new TypeError('Set the net price or the gross price of a sales article, not both.');
	}

	const translations = article.translations ?? {};

	for (const [culture, name] of Object.entries(translations)) {
		if (!/^[a-z]{2}-[A-Z]{2}$/.test(culture) || name === '') {
			throw new TypeError(`Translation "${culture}" needs a culture code such as nl-NL and a name.`);
		}
	}

	if (article.id !== undefined && article.version === undefined) {
		throw new TypeError('Saving over a sales article needs the version you read: start from salesArticleInput().');
	}

	return {
		...(article.id === undefined ? {} : { id: toGuid(article.id, 'Sales article ID'), version: article.version }),
		name: article.name,
		code: article.code ?? '',
		vatId: toGuid(article.vatCodeId, 'VAT code ID'),
		translations,
		// Leaving out a price lets Twinfield calculate it from the other one and the VAT code.
		netPrice: isSet(article.netPrice) ? jsonNumber(toUnitPrice(article.netPrice)) : undefined,
		grossPrice: isSet(article.grossPrice) ? jsonNumber(toUnitPrice(article.grossPrice)) : undefined,
		revenueTypeId: isSet(article.revenueTypeId) ? toGuid(article.revenueTypeId, 'Revenue type ID') : undefined,
		costCenterId: isSet(article.costCenterId) ? toGuid(article.costCenterId, 'Cost center ID') : undefined,
	};
}

/** @internal */
export function salesArticleFromJson(json: JsonReader, company: CompanyReference): SalesArticle {
	return {
		company,
		id: json.uuid('id'),
		name: json.string('name'),
		code: json.nullableString('code'),
		netPrice: unitPrice(json, 'netPrice'),
		grossPrice: unitPrice(json, 'grossPrice'),
		vatCodeId: json.uuid('vatId'),
		revenueTypeId: json.uuid('revenueTypeId'),
		costCenterId: json.nullableUuid('costCenterId'),
		translations: json.stringMap('translations'),
		version: json.int('version'),
	};
}

/** @internal */
export function cultureFromJson(json: JsonReader): Culture {
	return { code: json.string('code'), name: json.string('localisedName') };
}

function unitPrice(json: JsonReader, name: string): string {
	try {
		return toUnitPrice(json.decimal(name));
	} catch (error) {
		if (error instanceof TypeError) {
			throw json.invalid(name, 'a unit price of 0 or more with at most 4 decimals');
		}

		throw error;
	}
}

function isSet(value: string | null | undefined): value is string {
	return value !== undefined && value !== null && value !== '';
}
