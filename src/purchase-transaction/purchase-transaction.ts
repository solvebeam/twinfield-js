import type { DimensionReference } from '../office/office.js';
import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import type { XmlFragment } from '../soap/envelope.js';
import {
	type InvoiceTransactionBase,
	type InvoiceTransactionInputBase,
	invoiceTransactionFromXml,
	invoiceTransactionToInput,
	invoiceTransactionXml,
} from '../transaction/invoice-transaction.js';

/**
 * A purchase transaction as Twinfield returns it: the booking of one purchase invoice or credit note of a supplier.
 * The total line is credit for an invoice and debit for a credit note.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/purchase-transactions/
 */
export interface PurchaseTransaction extends InvoiceTransactionBase {
	/** `yyyy-mm-dd`; `null` when not set, which Twinfield allows for a purchase invoice entered by hand. */
	readonly dueDate: string | null;
	/** The supplier: `dim2` of the total line. */
	readonly supplier: DimensionReference;
}

/**
 * A purchase transaction to create: the booking of an invoice you received from a supplier.
 *
 * ```ts
 * {
 *   dayBook: 'INK',
 *   supplier: '2000',
 *   invoiceNumber: 'F-2026-118',
 *   date: '2026-11-09',
 *   dueDate: '2026-11-23',
 *   lines: [{ dim1: '7000', value: '100.00', vatCode: 'IH', vatValue: '21.00', description: 'Office supplies' }],
 * }
 * ```
 *
 * A line without `debitCredit` is a cost: debit for an invoice, credit for a credit note. The total line with the
 * supplier and the amount including VAT is calculated from the lines. New transactions are provisional unless
 * `final` is set.
 */
export interface PurchaseTransactionInput extends InvoiceTransactionInputBase {
	/** Supplier code (`dim2` of the total line), e.g. `2000`. */
	readonly supplier: string;
	/** `dim1` of the total line, e.g. `1600`. Without it, Twinfield takes the account of the supplier. */
	readonly payablesAccount?: string | null | undefined;
}

/** Changes for `update()`: a value you leave out keeps its current value; `lines` and `vatLines` replace all lines. */
export type PurchaseTransactionChanges = Partial<Omit<PurchaseTransactionInput, 'dayBook' | 'number'>>;

/** @internal */
export function purchaseTransactionFromXml(transaction: XmlReader, organisation: Organisation): PurchaseTransaction {
	// Live, a purchase invoice entered by hand can be without due date.
	const base = invoiceTransactionFromXml(transaction, organisation, 'credit');

	return { ...base, supplier: base.total.dim2 };
}

/**
 * The input with all values of the transaction, to change and pass to `save()`. `update()` does this for you.
 */
export function purchaseTransactionToInput(transaction: PurchaseTransaction): PurchaseTransactionInput & {
	readonly number: number;
} {
	return {
		...invoiceTransactionToInput(transaction),
		supplier: transaction.total.dim2.code,
		payablesAccount: transaction.total.dim1.code,
	};
}

/** @internal */
export function purchaseTransactionXml(input: PurchaseTransactionInput, company: string): XmlFragment {
	return invoiceTransactionXml(input, company, {
		name: 'Purchase transaction',
		lineSide: 'debit',
		relation: (input) => input.supplier,
		account: (input) => input.payablesAccount,
	});
}
