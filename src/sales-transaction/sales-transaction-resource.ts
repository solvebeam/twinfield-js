import { FinderType } from '../finder/finder-type.js';
import { OpenInvoiceSearch } from '../transaction/open-invoice.js';
import { TransactionResource } from '../transaction/transaction-resource.js';
import type { Twinfield } from '../twinfield.js';
import {
	type SalesTransaction,
	type SalesTransactionChanges,
	type SalesTransactionInput,
	salesTransactionFromXml,
	salesTransactionToInput,
	salesTransactionXml,
} from './sales-transaction.js';

/**
 * Sales transactions of the company: read, create, change, post, delete, change the pay status and search open
 * invoices.
 *
 * ```ts
 * const sales = twinfield.company('1000').salesTransactions;
 *
 * const transaction = await sales.get('VRK', 202600012);
 * const created = await sales.create({
 *   dayBook: 'VRK',
 *   customer: '1000',
 *   invoiceNumber: '2026-0042',
 *   date: '2026-11-09',
 *   dueDate: '2026-12-09',
 *   lines: [{ dim1: '8000', value: '100.00', vatCode: 'VH', vatValue: '21.00' }],
 * });
 * await sales.update('VRK', created.number, { paymentReference: '2026-0042' });
 * await sales.post('VRK', created.number);
 * await sales.excludeFromCollection('VRK', created.number);
 * ```
 *
 * Only provisional transactions can be changed, posted or deleted. Twinfield refusals are thrown as
 * `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/sales-transactions/
 */
export class SalesTransactionResource extends TransactionResource<
	SalesTransaction,
	SalesTransactionInput,
	SalesTransactionChanges
> {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		super(twinfield, {
			kind: 'Sales transactions',
			fromXml: salesTransactionFromXml,
			toXml: salesTransactionXml,
			toInput: salesTransactionToInput,
		});
		this.#twinfield = twinfield;
	}

	/** Includes the transaction in the collect process of Twinfield again (`changepaystatus`). */
	includeInCollection(dayBook: string, number: number, signal?: AbortSignal): Promise<void> {
		return this.client.changePayStatus(dayBook, number, true, signal);
	}

	/** Excludes the transaction from the collect process of Twinfield (`changepaystatus` with `paystatus` `N`). */
	excludeFromCollection(dayBook: string, number: number, signal?: AbortSignal): Promise<void> {
		return this.client.changePayStatus(dayBook, number, false, signal);
	}

	/**
	 * Open (unpaid) invoices, Finder type `IVT`, e.g. `openInvoices().customer('1000').get()`. Without `customer()` or
	 * `dim1()`, the results include open purchase invoices.
	 */
	openInvoices(): OpenInvoiceSearch {
		return OpenInvoiceSearch.of(this.#twinfield.finder(FinderType.OpenInvoices));
	}
}
