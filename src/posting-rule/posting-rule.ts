import type { CompanyReference } from '../organisation.js';
import type { JsonReader } from '../rest/json-reader.js';
import { RestSearch } from '../rest/rest-search.js';

/** Whether a posting rule belongs to a customer (`sales`) or a supplier (`purchase`). */
export type AccountPostingRuleType = 'sales' | 'purchase';

const TYPES: readonly AccountPostingRuleType[] = ['sales', 'purchase'];

/**
 * A posting rule of a customer or supplier on the REST API: how an invoice of the relation is divided over accounts.
 * In the XML web services posting rules are part of the dimension, see `PostingRule` of `customers.get()`.
 */
export interface AccountPostingRule {
	readonly company: CompanyReference;
	/** GUID of the posting rule. */
	readonly id: string;
	readonly type: AccountPostingRuleType;
	/** GUID of the customer or supplier: the `uid` of the dimension. */
	readonly accountId: string;
	/** GUID of the currency; `null` for all currencies. */
	readonly currencyId: string | null;
	/** Amount the rule applies to, e.g. `'926.00'`; `null` for any amount. */
	readonly amount: string | null;
	readonly description: string | null;
	readonly lines: readonly AccountPostingRuleLine[];
	readonly version: number;
	/** In UTC, e.g. `2012-08-20T10:11:58.607Z`. */
	readonly created: string;
	/** In UTC. */
	readonly modified: string;
	/** Code of the user who last changed it, e.g. `JDOE`. */
	readonly modifiedBy: string;
}

/** A line of a posting rule: where (a share of) the amount is posted. All references are GUIDs. */
export interface AccountPostingRuleLine {
	/** GUID of the general ledger account; `null` on a line that only sets a VAT code, which Twinfield has. */
	readonly generalLedgerAccountId: string | null;
	/** GUID of the company for intercompany posting; `null` for the own company. */
	readonly destinationCompanyId: string | null;
	readonly costCenterId: string | null;
	readonly projectId: string | null;
	readonly vatCodeId: string | null;
	/** Share of this line, e.g. `'50.7'`; `null` when the rule has one line or a fixed amount. */
	readonly ratio: string | null;
	readonly description: string | null;
}

/** Posting rules changed since a moment, from `postingRules.modifiedSince()`. */
export class AccountPostingRuleSearch extends RestSearch<AccountPostingRule> {}

/** @internal A posting rule of the REST API. */
export function accountPostingRuleFromJson(json: JsonReader, company: CompanyReference): AccountPostingRule {
	return {
		company,
		id: json.uuid('id'),
		type: json.enum('type', TYPES),
		accountId: json.uuid('accountId'),
		currencyId: json.nullableUuid('currencyId'),
		amount: json.nullableAmount('amount'),
		description: json.nullableString('description'),
		lines: json.list('lines').map(
			(line): AccountPostingRuleLine => ({
				generalLedgerAccountId: line.nullableUuid('generalLedgerAccount'),
				destinationCompanyId: line.nullableUuid('destinationCompany'),
				costCenterId: line.nullableUuid('costCenter'),
				projectId: line.nullableUuid('project'),
				vatCodeId: line.nullableUuid('vatCodeId'),
				ratio: line.nullableDecimal('ratio'),
				description: line.nullableString('description'),
			}),
		),
		version: json.int('version'),
		created: json.timestamp('created'),
		modified: json.timestamp('modified'),
		modifiedBy: json.string('modifiedBy'),
	};
}
