import type { CompanyReference } from '../organisation.js';
import type { JsonReader } from '../rest/json-reader.js';
import { RestSearch } from '../rest/rest-search.js';

/** The bank account of a PSD2 feed, and the company it belongs to. */
export interface Psd2FeedAccount {
	/** GUID of the feed account. */
	readonly id: string;
	/** GUID of the bank account in Twinfield. */
	readonly bankAccountId: string;
	/** GUID of the company. */
	readonly companyId: string;
	/** Code of the company, e.g. `1000`. */
	readonly companyCode: string;
	readonly companyName: string;
	readonly iban: string;
}

/**
 * A PSD2 bank feed: the consent of the bank to send the transactions of a bank account to Twinfield, and until when
 * it is valid.
 */
export interface Psd2Feed {
	/** GUID of the feed. */
	readonly id: string;
	/** When the account holder gave consent, in UTC, e.g. `2026-02-01T09:15:00Z`. */
	readonly consentOn: string;
	/** When the consent expires, in UTC; the holder must renew it before. */
	readonly expiresOn: string;
	readonly account: Psd2FeedAccount;
}

const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** A search on the PSD2 feeds, from `bankFeeds.psd2()`. */
export class Psd2FeedSearch extends RestSearch<Psd2Feed> {
	/** Search pattern, e.g. `NL91*`. */
	pattern(pattern: string): this {
		return this.with('searchPattern', pattern);
	}

	/** The feeds of all companies the user has access to, not only of the company of the client. */
	inAllCompanies(): this {
		return this.with('requestedCompanies', 'all');
	}

	/**
	 * Only feeds whose consent expires between these moments, e.g. to warn before it does; `null` for an open end.
	 *
	 * @param from A `Date`, or `yyyy-mm-ddThh:mm:ss` with `Z` or an offset.
	 */
	expiresBetween(from: Date | string | null, to: Date | string | null): this {
		return this.with('expiresOnFrom', moment('Expires from', from)).with('expiresOnTo', moment('Expires to', to));
	}

	/** Sort by a field, e.g. `expiresOn`. */
	orderBy(field: string, ascending = true): this {
		return this.sort(field, ascending);
	}
}

/** @internal An item of the list. */
export function psd2FeedFromJson(item: JsonReader, _company: CompanyReference): Psd2Feed {
	const account = item.object('feedAccount');

	return {
		id: item.uuid('id'),
		consentOn: item.timestamp('consentOn'),
		expiresOn: item.timestamp('expiresOn'),
		account: {
			id: account.uuid('id'),
			bankAccountId: account.uuid('bankAccountId'),
			companyId: account.uuid('companyId'),
			companyCode: account.string('companyCode'),
			companyName: account.string('companyName'),
			iban: account.string('iban'),
		},
	};
}

function moment(what: string, value: Date | string | null): string | null {
	if (value === null) {
		return null;
	}

	if (value instanceof Date) {
		if (Number.isNaN(value.getTime())) {
			throw new TypeError(`${what} is not a valid moment.`);
		}

		return value.toISOString();
	}

	if (!MOMENT.test(value) || Number.isNaN(new Date(value).getTime())) {
		throw new TypeError(`${what} must be a Date or yyyy-mm-ddThh:mm:ss with Z or an offset, "${value}" given.`);
	}

	return value;
}
