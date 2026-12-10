import { TransactionResource } from '../transaction/transaction-resource.js';
import type { Twinfield } from '../twinfield.js';
import {
	type BankTransaction,
	type BankTransactionChanges,
	type BankTransactionInput,
	bankTransactionFromXml,
	bankTransactionToInput,
	bankTransactionXml,
} from './bank-transaction.js';

/**
 * Bank transactions of the company: read, create, change, post and delete.
 *
 * ```ts
 * const bank = twinfield.company('1000').bankTransactions;
 *
 * const transaction = await bank.get('BNK', 202600045);
 * const created = await bank.create({
 *   dayBook: 'BNK',
 *   account: '1010',
 *   date: '2026-11-03',
 *   lines: [{ debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '121.00', invoiceNumber: '2026-0042' }],
 * });
 * await bank.update('BNK', created.number, { description: 'Statement 245' });
 * await bank.post('BNK', created.number);
 * ```
 *
 * Only provisional transactions can be changed, posted or deleted. Twinfield refusals are thrown as
 * `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/bank-transactions/
 */
export class BankTransactionResource extends TransactionResource<
	BankTransaction,
	BankTransactionInput,
	BankTransactionChanges
> {
	constructor(twinfield: Twinfield) {
		super(twinfield, {
			kind: 'Bank transactions',
			fromXml: bankTransactionFromXml,
			toXml: bankTransactionXml,
			toInput: bankTransactionToInput,
		});
	}
}
