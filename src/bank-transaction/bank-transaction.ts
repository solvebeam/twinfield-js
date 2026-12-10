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
 * A bank transaction as Twinfield returns it: one bank statement, with the total line on the bank account.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/bank-transactions/
 */
export type BankTransaction = StatementTransaction;

/**
 * A bank transaction to create: one bank statement. `account` is the bank account, the
 * `generalLedgerAccount` of the bank book (`twinfield.bankBooks.get('BNK')`).
 *
 * ```ts
 * {
 *   dayBook: 'BNK',
 *   account: '1010',
 *   date: '2026-11-03',
 *   statementNumber: 245,
 *   startValue: '1000.00',
 *   lines: [
 *     { debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '121.00', invoiceNumber: '2026-0042' },
 *     { debitCredit: 'debit', dim1: '4500', value: '10.00', vatCode: 'IH', vatValue: '2.10', description: 'Bank costs' },
 *   ],
 * }
 * ```
 *
 * A line is `credit` when money is received and `debit` when it is paid. The total line on the bank account and the
 * closing balance are calculated from the lines. New transactions are provisional unless `final` is set.
 */
export type BankTransactionInput = StatementTransactionInput;

/** Changes for `update()`: a value you leave out keeps its current value; `lines` and `vatLines` replace all lines. */
export type BankTransactionChanges = Partial<Omit<BankTransactionInput, 'dayBook' | 'number'>>;

/** @internal */
export function bankTransactionFromXml(transaction: XmlReader, organisation: Organisation): BankTransaction {
	return statementTransactionFromXml(transaction, organisation);
}

/** The input with all values of the transaction, to change and pass to `save()`. `update()` does this for you. */
export function bankTransactionToInput(transaction: BankTransaction): BankTransactionInput & {
	readonly number: number;
} {
	return statementTransactionToInput(transaction);
}

/** @internal */
export function bankTransactionXml(input: BankTransactionInput, company: string): XmlFragment {
	return statementTransactionXml(input, company, 'Bank transaction');
}
