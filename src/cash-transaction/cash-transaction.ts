import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import type { XmlFragment } from '../soap/envelope.js';
import {
	type StatementTransaction,
	type StatementTransactionInput,
	statementTransactionFromXml,
	statementTransactionToInput,
	statementTransactionXml,
} from '../transaction/statement-transaction.js';

/**
 * A cash transaction as Twinfield returns it: one cash statement, with the total line on the cash account.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/cash-transactions/
 */
export type CashTransaction = StatementTransaction;

/**
 * A cash transaction to create: one cash statement, e.g. a day of the cash register. `account` is the cash account, the
 * `generalLedgerAccount` of the cash book (`twinfield.cashBooks.get('KAS')`).
 *
 * ```ts
 * {
 *   dayBook: 'KAS',
 *   account: '1000',
 *   date: '2026-11-03',
 *   statementNumber: 245,
 *   startValue: '1000.00',
 *   lines: [
 *     { debitCredit: 'credit', dim1: '8000', value: '413.22', vatCode: 'VH', vatValue: '86.78' },
 *     { debitCredit: 'debit', dim1: '4300', value: '20.00', vatCode: 'IH', vatValue: '4.20', description: 'Coffee' },
 *   ],
 * }
 * ```
 *
 * A line is `credit` when money is received and `debit` when it is paid. The total line on the cash account and the
 * closing balance are calculated from the lines. New transactions are provisional unless `final` is set.
 */
export type CashTransactionInput = StatementTransactionInput;

/** Changes for `update()`: a value you leave out keeps its current value; `lines` and `vatLines` replace all lines. */
export type CashTransactionChanges = Partial<Omit<CashTransactionInput, 'dayBook' | 'number'>>;

/** @internal */
export function cashTransactionFromXml(transaction: XmlReader, organisation: Organisation): CashTransaction {
	return statementTransactionFromXml(transaction, organisation);
}

/** The input with all values of the transaction, to change and pass to `save()`. `update()` does this for you. */
export function cashTransactionToInput(transaction: CashTransaction): CashTransactionInput & {
	readonly number: number;
} {
	return statementTransactionToInput(transaction);
}

/** @internal */
export function cashTransactionXml(input: CashTransactionInput, company: string): XmlFragment {
	return statementTransactionXml(input, company, 'Cash transaction');
}
