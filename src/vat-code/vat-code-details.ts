import type { CompanyReference } from '../organisation.js';
import type { JsonReader } from '../rest/json-reader.js';
import { RestSearch } from '../rest/rest-search.js';
import { toPercentage } from './vat-code.js';
import type { VatCodeType } from './vat-code-reference.js';

/** A name of a VAT code or rate in another language. */
export interface VatCodeTranslation {
	/** E.g. `en`. */
	readonly language: string;
	readonly name: string;
	readonly shortName: string | null;
	readonly invoiceText: string | null;
}

/** A line of a VAT rate: which share of the VAT is posted on which account (REST API). */
export interface VatAllocationRule {
	/** GUID of the rule. */
	readonly id: string;
	/** `true` for a line with the VAT amount, `false` for a line with the base amount. */
	readonly isVatLine: boolean;
	/** Share of the VAT, e.g. `'100'`; negative for reverse charge. */
	readonly percentage: string;
	/** GUID of the general ledger account. */
	readonly generalLedgerAccountId: string | null;
	/** GUID of the cost center. */
	readonly costCenterId: string | null;
	/** GUID of the VAT group: the box of the VAT return. */
	readonly vatGroupId: string | null;
}

/** A rate of a VAT code from a start date on (REST API). */
export interface VatRate {
	/** GUID of the rate. */
	readonly id: string;
	readonly name: string;
	readonly shortName: string;
	/** `yyyy-mm-dd`. */
	readonly startDate: string;
	/** The VAT rate without trailing zeros, e.g. `'21'`. */
	readonly percentage: string;
	/** GUID of the account for VAT on payment discount; `null` when the country has none. */
	readonly discountAccountId: string | null;
	/** GUID of the account for written off VAT; `null` when the country has none. */
	readonly writeOffAccountId: string | null;
	readonly translations: readonly VatCodeTranslation[];
	readonly allocationRules: readonly VatAllocationRule[];
	readonly version: number;
	/** UTC, e.g. `2013-11-17T07:16:01.377Z`. */
	readonly createdAt: string;
	readonly lastModifiedAt: string;
	/** Code of the user who changed the rate last. */
	readonly modifiedBy: string;
}

/**
 * A VAT code of the REST API: with GUIDs, translations and invoice text, but the accounts as GUIDs only. The
 * classic `get()` gives the account codes and VAT groups.
 */
export interface VatCodeDetails {
	readonly company: CompanyReference;
	/** GUID of the VAT code. */
	readonly id: string;
	readonly code: string;
	readonly type: VatCodeType;
	readonly name: string;
	readonly shortName: string;
	readonly invoiceText: string | null;
	readonly translations: readonly VatCodeTranslation[];
	/** In the order of the REST API. */
	readonly rates: readonly VatRate[];
	readonly version: number;
	/** UTC. */
	readonly createdAt: string;
	readonly lastModifiedAt: string;
	readonly modifiedBy: string;
}

/** The rate that applies on a date (`yyyy-mm-dd`): the one with the latest start date on or before it. */
export function vatRateOn(vatCode: VatCodeDetails, date: string): VatRate | undefined {
	const day = date.slice(0, 10);

	return vatCode.rates
		.filter((rate) => rate.startDate <= day)
		.reduce<VatRate | undefined>(
			(latest, rate) => (latest === undefined || rate.startDate > latest.startDate ? rate : latest),
			undefined,
		);
}

/** Searches the VAT codes of the REST API; created by `vatCodes.searchDetails()`. */
export class VatCodeDetailsSearch extends RestSearch<VatCodeDetails> {
	/** On code and name, e.g. `V*`. */
	pattern(pattern: string): this {
		return this.with('searchPattern', pattern);
	}

	type(type: VatCodeType): this {
		return this.with('type', type);
	}

	orderByCode(ascending = true): this {
		return this.sort('code', ascending);
	}

	orderByName(ascending = true): this {
		return this.sort('name', ascending);
	}

	orderByType(ascending = true): this {
		return this.sort('type', ascending);
	}
}

/**
 * From the JSON of the REST API.
 *
 * @internal
 */
export function vatCodeDetailsFromJson(json: JsonReader, company: CompanyReference): VatCodeDetails {
	return {
		company,
		id: json.uuid('id'),
		code: json.string('code'),
		type: json.enum('type', ['purchase', 'sales']),
		name: json.string('name'),
		shortName: json.string('shortName'),
		invoiceText: json.nullableString('invoiceText'),
		translations: translations(json),
		rates: json.list('rates').map(rateFromJson),
		version: json.int('version'),
		createdAt: json.timestamp('createdAt'),
		lastModifiedAt: json.timestamp('lastModifiedAt'),
		modifiedBy: json.string('modifiedBy'),
	};
}

function rateFromJson(rate: JsonReader): VatRate {
	return {
		id: rate.uuid('id'),
		name: rate.string('name'),
		shortName: rate.string('shortName'),
		startDate: rate.date('startDate'),
		percentage: percentage(rate),
		discountAccountId: rate.nullableUuid('discountAccountId'),
		writeOffAccountId: rate.nullableUuid('writeOffAccountId'),
		translations: translations(rate),
		allocationRules: rate.list('allocationRules').map((rule) => ({
			id: rule.uuid('ruleId'),
			isVatLine: rule.bool('isVatLine'),
			percentage: percentage(rule),
			generalLedgerAccountId: rule.nullableUuid('generalLedgerAccountId'),
			costCenterId: rule.nullableUuid('costCenterAccountId'),
			vatGroupId: rule.nullableUuid('vatGroupId'),
		})),
		version: rate.int('version'),
		createdAt: rate.timestamp('createdAt'),
		lastModifiedAt: rate.timestamp('lastModifiedAt'),
		modifiedBy: rate.string('modifiedBy'),
	};
}

function percentage(json: JsonReader): string {
	try {
		return toPercentage(json.decimal('percent'));
	} catch (error) {
		if (error instanceof TypeError) {
			throw json.invalid('percent', 'a percentage with at most 9 decimals');
		}

		throw error;
	}
}

function translations(json: JsonReader): VatCodeTranslation[] {
	return json.list('translations').map((translation) => ({
		language: translation.string('language'),
		name: translation.string('name'),
		shortName: translation.nullableString('shortName'),
		invoiceText: translation.nullableString('invoiceText'),
	}));
}
