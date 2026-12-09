import { FinderType } from '../finder/finder-type.js';
import { OpenInvoiceSearch } from '../transaction/open-invoice.js';
import { TransactionResource } from '../transaction/transaction-resource.js';
import type { Twinfield } from '../twinfield.js';
import {
	type PurchaseTransaction,
	type PurchaseTransactionChanges,
	type PurchaseTransactionInput,
	purchaseTransactionFromXml,
	purchaseTransactionToInput,
	purchaseTransactionXml,
} from './purchase-transaction.js';

/**
 * Purchase transactions of the company: read, create, change, post, delete, change the pay status and search open
 * invoices.
 *
 * ```ts
 * const purchases = twinfield.company('1000').purchaseTransactions;
 *
 * const transaction = await purchases.get('INK', 202600021);
 * const created = await purchases.create({
 *   dayBook: 'INK',
 *   supplier: '2000',
 *   invoiceNumber: 'F-2026-118',
 *   date: '2026-11-09',
 *   dueDate: '2026-11-23',
 *   lines: [{ dim1: '7000', value: '100.00', vatCode: 'IH', vatValue: '21.00' }],
 * });
 * await purchases.update('INK', created.number, { paymentReference: '1234567890123456' });
 * await purchases.post('INK', created.number);
 * await purchases.excludeFromPaymentRuns('INK', created.number);
 * ```
 *
 * Only provisional transactions can be changed, posted or deleted. Twinfield refusals are thrown as
 * `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/purchase-transactions/
 */
export class PurchaseTransactionResource extends TransactionResource<
	PurchaseTransaction,
	PurchaseTransactionInput,
	PurchaseTransactionChanges
> {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		super(twinfield, {
			kind: 'Purchase transactions',
			fromXml: purchaseTransactionFromXml,
			toXml: purchaseTransactionXml,
			toInput: purchaseTransactionToInput,
		});
		this.#twinfield = twinfield;
	}

	/** Includes the transaction in the payment runs of Twinfield again (`changepaystatus`). */
	includeInPaymentRuns(dayBook: string, number: number, signal?: AbortSignal): Promise<void> {
		return this.client.changePayStatus(dayBook, number, true, signal);
	}

	/** Excludes the transaction from the payment runs of Twinfield (`changepaystatus` with `paystatus` `N`). */
	excludeFromPaymentRuns(dayBook: string, number: number, signal?: AbortSignal): Promise<void> {
		return this.client.changePayStatus(dayBook, number, false, signal);
	}

	/**
	 * Open (unpaid) invoices, Finder type `IVT`, e.g. `openInvoices().supplier('2000').get()`. Without `supplier()` or
	 * `dim1()`, the results include open sales invoices.
	 */
	openInvoices(): OpenInvoiceSearch {
		return OpenInvoiceSearch.of(this.#twinfield.finder(FinderType.OpenInvoices));
	}
}
