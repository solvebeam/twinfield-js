import { TransactionResource } from '../transaction/transaction-resource.js';
import type { Twinfield } from '../twinfield.js';
import {
	type CashTransaction,
	type CashTransactionChanges,
	type CashTransactionInput,
	cashTransactionFromXml,
	cashTransactionToInput,
	cashTransactionXml,
} from './cash-transaction.js';

/**
 * Cash transactions of the company: read, create, change, post and delete.
 *
 * ```ts
 * const cash = twinfield.company('1000').cashTransactions;
 *
 * const transaction = await cash.get('KAS', 202600045);
 * const created = await cash.create({
 *   dayBook: 'KAS',
 *   account: '1000',
 *   date: '2026-11-03',
 *   lines: [{ debitCredit: 'credit', dim1: '8000', value: '41.32', vatCode: 'VH', vatValue: '8.68' }],
 * });
 * await cash.update('KAS', created.number, { description: 'Statement 245' });
 * await cash.post('KAS', created.number);
 * ```
 *
 * Only provisional transactions can be changed, posted or deleted. Twinfield refusals are thrown as
 * `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/cash-transactions/
 */
export class CashTransactionResource extends TransactionResource<
	CashTransaction,
	CashTransactionInput,
	CashTransactionChanges
> {
	constructor(twinfield: Twinfield) {
		super(twinfield, {
			kind: 'Cash transactions',
			fromXml: cashTransactionFromXml,
			toXml: cashTransactionXml,
			toInput: cashTransactionToInput,
		});
	}
}
