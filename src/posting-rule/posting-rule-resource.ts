import { toMoment } from '../dates.js';
import type { Twinfield } from '../twinfield.js';
import { AccountPostingRuleSearch, accountPostingRuleFromJson } from './posting-rule.js';

/**
 * Posting rules of the customers and suppliers of the company (REST API). Read-only; scope `readCustomers` or
 * `readSuppliers`.
 *
 * ```ts
 * const rules = twinfield.company('1000').postingRules.modifiedSince(new Date(Date.now() - 86_400_000));
 *
 * for await (const rule of rules) console.log(rule.type, rule.accountId, rule.lines.length, 'lines');
 * ```
 *
 * @see https://api.accounting.twinfield.com/Api/swagger/ui/index#!/Posting32Rules
 */
export class PostingRuleResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * Posting rules changed on or after this moment; Twinfield requires one. Use a moment long ago, e.g.
	 * `'2000-01-01T00:00:00Z'`, for all posting rules.
	 *
	 * @param since A `Date`, or `yyyy-mm-ddThh:mm:ss` with `Z` or an offset.
	 * @throws TypeError For an invalid `Date`, or a moment without time zone.
	 */
	modifiedSince(since: Date | string): AccountPostingRuleSearch {
		return new AccountPostingRuleSearch(
			this.#twinfield,
			'/organisations/{organisationId}/companies/{companyId}/bookkeeping/postingrule',
			accountPostingRuleFromJson,
			{ modifiedSince: toMoment(since, 'Modified since') },
		);
	}
}
