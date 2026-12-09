import { CompanyError } from '../company-error.js';
import { parseIsoDate } from '../dates.js';
import type { Twinfield } from '../twinfield.js';
import {
	type DeletedTransaction,
	type DeletedTransactionFilter,
	deletedTransactionFromResult,
} from './deleted-transaction.js';

/**
 * The deleted transactions of the company, through the DeletedTransactionsService (a Command & Query web service).
 *
 * ```ts
 * const deleted = await twinfield.company('1000').deletedTransactions.list({ from: '2026-11-01' });
 *
 * for (const transaction of deleted) console.log(transaction.dayBook, transaction.number, transaction.reason);
 * ```
 *
 * Useful to keep a copy of the transactions in sync: transactions deleted in Twinfield (through the API or in
 * Twinfield itself) show up here, for all day books. Errors are thrown as `CommandQueryFaultError`, with an
 * `errorCode` from {@link DeletedTransactionsServiceFaultCode}.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/deleted-transactions/
 */
export class DeletedTransactionResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * Deleted transactions, newest deletion first, optionally of one day book and deleted between two days (both
	 * included). Without filters you get all deleted transactions of the company, which can be thousands: Twinfield
	 * has no paging.
	 *
	 * @throws TypeError For an empty day book, an invalid date, or a from date after the to date.
	 */
	async list(filter: DeletedTransactionFilter = {}, signal?: AbortSignal): Promise<DeletedTransaction[]> {
		const { dayBook, from, to } = filter;

		if (dayBook === '') {
			throw new TypeError('Day book code must not be empty; leave it out for all day books.');
		}

		for (const date of [from, to]) {
			if (date !== undefined && parseIsoDate(date) === undefined) {
				throw new TypeError(`"${date}" is not a date: yyyy-mm-dd.`);
			}
		}

		// ISO dates compare as strings.
		if (from !== undefined && to !== undefined && from > to) {
			throw new TypeError(`From date ${from} is after to date ${to}.`);
		}

		const companyCode = this.#twinfield.companyCode;

		if (companyCode === undefined) {
			throw new CompanyError("Command & Query web services need a company: use company('1000') first.");
		}

		// Field order follows the WSDL. Twinfield reads the company from this field, not from the header. The dates
		// are sent at midnight, so the request shows that only the date counts.
		const result = await this.#twinfield.query(
			'DeletedTransactionsService',
			{
				type: 'GetDeletedTransactions',
				fields: {
					CompanyCode: companyCode,
					DateFrom: from === undefined ? null : `${from}T00:00:00`,
					DateTo: to === undefined ? null : `${to}T00:00:00`,
					Daybook: dayBook ?? null,
				},
			},
			'GetDeletedTransactionsResult',
			signal,
		);
		const company = await this.#twinfield.companyReference(signal);

		return result
			.list('DeletedTransactions', 'DeletedTransaction')
			.map((transaction) => deletedTransactionFromResult(transaction, company));
	}
}
