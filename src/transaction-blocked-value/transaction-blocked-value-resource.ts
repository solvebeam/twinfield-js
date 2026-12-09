import { CompanyError } from '../company-error.js';
import type { Twinfield } from '../twinfield.js';
import { toAmount } from '../values.js';

const SERVICE = 'TransactionBlockedValueService';

/**
 * Error codes of the TransactionBlockedValueService, in `CommandQueryFaultError.errorCode` (type
 * `TransactionBlockedValueServiceFault`).
 */
export const TransactionBlockedValueServiceFaultCode = {
	/** Twinfield refused to register the blocked value; the message says why. */
	BlockedValueCannotBeRegistered: 'BlockedValueCannotBeRegistered',
	/** Twinfield refused to remove the blocked value; the message says why. */
	BlockedValueCannotBeUnregistered: 'BlockedValueCannotBeUnregistered',
} as const;

export type TransactionBlockedValueServiceFaultCode =
	(typeof TransactionBlockedValueServiceFaultCode)[keyof typeof TransactionBlockedValueServiceFaultCode];

/**
 * Blocked values of transaction lines, through the TransactionBlockedValueService (a Command & Query web service).
 *
 * ```ts
 * const blocked = twinfield.company('1000').transactionBlockedValues;
 *
 * await blocked.register('INK', 202600021, 1, '2000.00');
 * await blocked.unregister('INK', 202600021, 1);
 * ```
 *
 * The line is the id of a line of the transaction. The service only has these two commands: a blocked value cannot
 * be read back through it. Errors are thrown as `CommandQueryFaultError`, with an `errorCode` from
 * {@link TransactionBlockedValueServiceFaultCode}.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/transaction-blocked-value/
 */
export class TransactionBlockedValueResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * Associates a blocked value with a line of a transaction.
	 *
	 * @param dayBook The day book code (Twinfield calls it the transaction code), e.g. `INK` or `MEMO`.
	 * @param number The transaction number, e.g. `202600021`.
	 * @param line The line id within the transaction, from 1.
	 * @param value E.g. `'2000.00'`; at most two decimals.
	 */
	async register(dayBook: string, number: number, line: number, value: string, signal?: AbortSignal): Promise<void> {
		checkLine(dayBook, number, line);
		const blockedValue = toAmount(value);

		// Field order follows the WSDL (alphabetical); the documentation example uses another order.
		await this.#twinfield.process(
			SERVICE,
			{
				type: 'RegisterBlockedAmountForTransaction',
				fields: {
					BlockedValue: blockedValue,
					CompanyCode: this.#companyCode(),
					TransactionCode: dayBook,
					TransactionLineId: line,
					TransactionNumber: number,
				},
			},
			signal,
		);
	}

	/** Removes the blocked value from a line of a transaction. */
	async unregister(dayBook: string, number: number, line: number, signal?: AbortSignal): Promise<void> {
		checkLine(dayBook, number, line);

		await this.#twinfield.process(
			SERVICE,
			{
				type: 'UnregisterBlockedAmountForTransaction',
				fields: {
					CompanyCode: this.#companyCode(),
					TransactionCode: dayBook,
					TransactionLineId: line,
					TransactionNumber: number,
				},
			},
			signal,
		);
	}

	/** Twinfield reads the company from the command, so it is always the company of the client. */
	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Command & Query web services need a company: use company('1000') first.");
		}

		return code;
	}
}

function checkLine(dayBook: string, number: number, line: number): void {
	if (dayBook === '') {
		throw new TypeError('Day book code must not be empty.');
	}

	if (!Number.isSafeInteger(number) || number < 1) {
		throw new TypeError(`Transaction number must be a positive whole number, got ${number}.`);
	}

	if (!Number.isSafeInteger(line) || line < 1) {
		throw new TypeError(`Transaction line id must be a positive whole number, got ${line}.`);
	}
}
