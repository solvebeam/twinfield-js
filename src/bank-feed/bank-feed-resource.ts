import type { Twinfield } from '../twinfield.js';
import { Psd2FeedSearch, psd2FeedFromJson } from './bank-feed.js';

/**
 * Bank feeds of the company (REST API, Feeds). Read-only; scope `readBankAccounts`.
 *
 * ```ts
 * const soon = twinfield.company('1000').bankFeeds.psd2().inAllCompanies().expiresBetween(null, '2026-12-31T00:00:00Z');
 *
 * for await (const feed of soon) console.log(feed.account.iban, 'expires', feed.expiresOn);
 * ```
 *
 * @see https://api.accounting.twinfield.com/Api/swagger/ui/index#!/Feeds
 */
export class BankFeedResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** PSD2 feeds: of the company of the client, or of all companies with `inAllCompanies()`. */
	psd2(): Psd2FeedSearch {
		return new Psd2FeedSearch(
			this.#twinfield,
			'/organisations/{organisationId}/companies/{companyId}/banks/feeds/psd2',
			psd2FeedFromJson,
			{ requestedCompanies: 'current' },
		);
	}
}
