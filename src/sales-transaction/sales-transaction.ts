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
	requiredDueDate,
} from '../transaction/invoice-transaction.js';

/**
 * A sales transaction as Twinfield returns it: the booking of one sales invoice or credit note. The total line is
 * debit for an invoice and credit for a credit note.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/sales-transactions/
 */
export interface SalesTransaction extends InvoiceTransactionBase {
	/** `yyyy-mm-dd`. */
	readonly dueDate: string;
	/** The customer: `dim2` of the total line. */
	readonly customer: DimensionReference;
}

/**
 * A sales transaction to create: the booking of an invoice you made in your own software.
 *
 * ```ts
 * {
 *   dayBook: 'VRK',
 *   customer: '1000',
 *   invoiceNumber: '2026-0042',
 *   date: '2026-11-09',
 *   dueDate: '2026-12-09',
 *   lines: [{ dim1: '8000', value: '100.00', vatCode: 'VH', vatValue: '21.00', description: 'Consultancy' }],
 * }
 * ```
 *
 * A line without `debitCredit` is revenue: credit for an invoice, debit for a credit note. The total line with the
 * customer and the amount including VAT is calculated from the lines. New transactions are provisional unless
 * `final` is set.
 */
export interface SalesTransactionInput extends InvoiceTransactionInputBase {
	/** Customer code (`dim2` of the total line), e.g. `1000`. */
	readonly customer: string;
	/** `dim1` of the total line, e.g. `1300`. Without it, Twinfield takes the account of the customer. */
	readonly receivablesAccount?: string | null | undefined;
}

/** Changes for `update()`: a value you leave out keeps its current value; `lines` and `vatLines` replace all lines. */
export type SalesTransactionChanges = Partial<Omit<SalesTransactionInput, 'dayBook' | 'number'>>;

/** @internal */
export function salesTransactionFromXml(transaction: XmlReader, organisation: Organisation): SalesTransaction {
	const base = invoiceTransactionFromXml(transaction, organisation, 'debit');

	return { ...base, dueDate: requiredDueDate(transaction), customer: base.total.dim2 };
}

/**
 * The input with all values of the transaction, to change and pass to `save()`. `update()` does this for you.
 */
export function salesTransactionToInput(transaction: SalesTransaction): SalesTransactionInput & {
	readonly number: number;
} {
	return {
		...invoiceTransactionToInput(transaction),
		customer: transaction.total.dim2.code,
		receivablesAccount: transaction.total.dim1.code,
	};
}

/** @internal */
export function salesTransactionXml(input: SalesTransactionInput, company: string): XmlFragment {
	return invoiceTransactionXml(input, company, {
		name: 'Sales transaction',
		lineSide: 'credit',
		relation: (input) => input.customer,
		account: (input) => input.receivablesAccount,
	});
}
