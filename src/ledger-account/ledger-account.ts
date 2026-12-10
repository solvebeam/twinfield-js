import { toMoment } from '../dates.js';
import type { SubAnalysis } from '../general-ledger-account/general-ledger-account.js';
import type { CompanyReference } from '../organisation.js';
import type { JsonReader } from '../rest/json-reader.js';
import { RestSearch } from '../rest/rest-search.js';

/** Kind of ledger account in the REST API: a general ledger account or another dimension. */
export type LedgerAccountType =
	| 'activity'
	/** Balance sheet account (`BAS`). */
	| 'balance'
	| 'costCenter'
	/** Supplier (`CRD`). */
	| 'creditor'
	/** Customer (`DEB`). */
	| 'debtor'
	| 'fixedAsset'
	/** Profit and loss account (`PNL`). */
	| 'profitAndLoss'
	| 'project';

const TYPES: readonly LedgerAccountType[] = [
	'activity',
	'balance',
	'costCenter',
	'creditor',
	'debtor',
	'fixedAsset',
	'profitAndLoss',
	'project',
];

/** The REST values of `subanalysis`, as the `SubAnalysis` of the general ledger accounts. */
const SUB_ANALYSIS: Readonly<Record<string, SubAnalysis>> = {
	mandatory: 'required',
	forbidden: 'notAllowed',
	allowed: 'optional',
};

/**
 * A ledger account of the REST API (Bookkeeping Ledger Accounts): a general ledger account or another dimension,
 * with its GUID. The GUID is the `uid` of the dimension in the XML web services, so the two can be joined.
 */
export interface LedgerAccount {
	readonly company: CompanyReference;
	/** GUID, e.g. `71106920-53fc-46d6-9e7f-f6d388454455`. */
	readonly id: string;
	/** E.g. `8000`. */
	readonly code: string;
	readonly name: string;
	readonly type: LedgerAccountType;
	/** Whether transaction lines on the account need a dimension 2 (customer, supplier or cost center). */
	readonly subAnalysis: SubAnalysis;
	/** GUID of the default parent account; `null` when there is none. */
	readonly defaultParentAccountId: string | null;
}

/** A search on the ledger accounts, from `ledgerAccounts.search()`. */
export class LedgerAccountSearch extends RestSearch<LedgerAccount> {
	/** Search pattern on code and name, e.g. `80*`; `*` matches anything. */
	pattern(pattern: string): this {
		return this.with('searchPattern', pattern);
	}

	/** Only accounts of these types, e.g. `types('balance', 'profitAndLoss')`; none removes the filter. */
	types(...types: LedgerAccountType[]): this {
		for (const type of types) {
			if (!TYPES.includes(type)) {
				throw new TypeError(`Ledger account type must be one of ${TYPES.join(', ')}, "${String(type)}" given.`);
			}
		}

		return this.with('types', types.length === 0 ? null : types.join(','));
	}

	/**
	 * Only accounts changed on or after this moment.
	 *
	 * @param since A `Date`, or `yyyy-mm-ddThh:mm:ss` with `Z` or an offset.
	 */
	modifiedSince(since: Date | string): this {
		return this.with('modifiedSince', toMoment(since, 'Modified since'));
	}

	orderByCode(ascending = true): this {
		return this.sort('code', ascending);
	}

	orderByName(ascending = true): this {
		return this.sort('name', ascending);
	}
}

/** @internal An account of the REST API. */
export function ledgerAccountFromJson(json: JsonReader, company: CompanyReference): LedgerAccount {
	const type = json.string('type');
	const subAnalysis = SUB_ANALYSIS[json.string('subanalysis')];

	if (!TYPES.includes(type as LedgerAccountType)) {
		throw json.invalid('type', `one of ${TYPES.join(', ')}`);
	}

	if (subAnalysis === undefined) {
		throw json.invalid('subanalysis', 'mandatory, forbidden or allowed');
	}

	return {
		company,
		id: json.uuid('id'),
		code: json.string('code'),
		name: json.string('name'),
		type: type as LedgerAccountType,
		subAnalysis,
		defaultParentAccountId: json.nullableUuid('defaultParentAccountId'),
	};
}
