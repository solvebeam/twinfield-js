import type { ResultReader } from '../command-query/result-reader.js';
import type { CompanyReference } from '../organisation.js';

/** A deleted transaction, as the DeletedTransactionsService returns it. */
export interface DeletedTransaction {
	/** The company (office) with its organisation. */
	readonly company: CompanyReference;
	/** The day book (transaction type) code, e.g. `BNK`, `INK` or `MEMO`. */
	readonly dayBook: string;
	/** The transaction number, e.g. `202600045`. */
	readonly number: number;
	/** The date of the transaction, `yyyy-mm-dd`. */
	readonly transactionDate: string;
	/** When the transaction was deleted, as Twinfield sends it (local time, no time zone), e.g. `2026-11-04T05:31:52.42`. */
	readonly deletionDate: string;
	/** The code of the user who deleted the transaction, e.g. `JDOE`. */
	readonly user: string;
	/** The reason given when deleting; Twinfield requires one. */
	readonly reason: string;
}

/** Filters for `DeletedTransactionResource.list()`. Both days are included; only the date counts. */
export interface DeletedTransactionFilter {
	/** The day book code, e.g. `BNK`. An unknown code gives the fault `InvalidDaybook`. */
	readonly dayBook?: string | undefined;
	/** The first day of deletion, `yyyy-mm-dd`. */
	readonly from?: string | undefined;
	/** The last day of deletion, `yyyy-mm-dd`. */
	readonly to?: string | undefined;
}

/**
 * Error codes of the DeletedTransactionsService, in `CommandQueryFaultError.errorCode` (type
 * `DeletedTransactionsServiceFault`).
 */
export const DeletedTransactionsServiceFaultCode = {
	/** The company does not exist (`De kantoorcode bestaat niet.`). */
	InvalidCompanyCode: 'InvalidCompanyCode',
	/** The day book does not exist (`Dagboek XXXX bestaat niet.`). */
	InvalidDaybook: 'InvalidDaybook',
	/** The from date is after the to date. `list()` checks this before sending. */
	InvalidDates: 'InvalidDates',
} as const;

export type DeletedTransactionsServiceFaultCode =
	(typeof DeletedTransactionsServiceFaultCode)[keyof typeof DeletedTransactionsServiceFaultCode];

/** From a `DeletedTransaction` element of the `GetDeletedTransactions` result. */
export function deletedTransactionFromResult(transaction: ResultReader, company: CompanyReference): DeletedTransaction {
	return {
		company,
		dayBook: transaction.string('Daybook'),
		number: transaction.wholeNumber('TransactionNumber'),
		// A date at midnight: the time says nothing.
		transactionDate: transaction.dateTime('TransactionDate').slice(0, 10),
		deletionDate: transaction.dateTime('DeletionDate'),
		user: transaction.string('User'),
		reason: transaction.string('ReasonForDeletion'),
	};
}
