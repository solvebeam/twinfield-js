import { TransactionResource } from '../transaction/transaction-resource.js';
import type { Twinfield } from '../twinfield.js';
import {
	type JournalTransaction,
	type JournalTransactionChanges,
	type JournalTransactionInput,
	journalTransactionFromXml,
	journalTransactionToInput,
	journalTransactionXml,
} from './journal-transaction.js';

/**
 * Journal transactions of the company: read, create, change, post and delete.
 *
 * ```ts
 * const journal = twinfield.company('1000').journalTransactions;
 *
 * const transaction = await journal.get('MEMO', 202600003);
 * const created = await journal.create({
 *   dayBook: 'MEMO',
 *   date: '2026-11-30',
 *   lines: [
 *     { debitCredit: 'debit', dim1: '4008', value: '435.55' },
 *     { debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '435.55', invoiceNumber: '11001770' },
 *   ],
 * });
 * await journal.update('MEMO', created.number, { freeText1: 'Correction' });
 * await journal.post('MEMO', created.number);
 * ```
 *
 * Only provisional transactions can be changed, posted or deleted. Twinfield refusals are thrown as
 * `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/journal-transactions/
 */
export class JournalTransactionResource extends TransactionResource<
	JournalTransaction,
	JournalTransactionInput,
	JournalTransactionChanges
> {
	constructor(twinfield: Twinfield) {
		super(twinfield, {
			kind: 'Journal transactions',
			fromXml: journalTransactionFromXml,
			toXml: journalTransactionXml,
			toInput: journalTransactionToInput,
		});
	}
}
