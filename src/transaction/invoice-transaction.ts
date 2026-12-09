import type { Organisation } from '../organisation.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, optionalElement, type XmlFragment } from '../soap/envelope.js';
import { centsToAmount, checkMaxLength } from '../values.js';
import {
	type DebitCreditSide,
	type DetailLine,
	type InvoiceTotalLine,
	optionalDate,
	optionalString,
	requiredDate,
	requireInvoiceTotal,
	type TransactionBase,
	transactionBaseFromXml,
	transactionLinesFromXml,
	type VatLine,
} from './transaction.js';
import {
	checkDimension,
	type DetailLineInput,
	detailLineToInput,
	optionalFreeChar,
	optionalText,
	optionalXmlDate,
	type TransactionInputBase,
	transactionBaseToInput,
	transactionXml,
} from './transaction-input.js';

/** What a sales and a purchase transaction have in common, as Twinfield returns them. */
export interface InvoiceTransactionBase extends TransactionBase {
	/** Invoice number, e.g. `2026-0042`; not the transaction number. */
	readonly invoiceNumber: string;
	/** Payment reference, e.g. a structured reference; `null` when not set. */
	readonly paymentReference: string | null;
	/** The line with the customer or supplier and the total including VAT. */
	readonly total: InvoiceTotalLine;
	/** The revenue or costs, without VAT. */
	readonly details: readonly DetailLine[];
	readonly vat: readonly VatLine[];
	/** Whether it is a credit note: the total line is on the other side than for an invoice. */
	readonly creditNote: boolean;
	/** Total including VAT, signed: positive for an invoice, negative for a credit note. */
	readonly value: string;
	/** Fully paid: matched with payments. */
	readonly paid: boolean;
}

/**
 * What a sales and a purchase transaction to create have in common: an invoice number, a due date, a payment
 * reference and a total line with the customer or supplier, which the SDK calculates from the lines, so the
 * transaction always balances.
 */
export interface InvoiceTransactionInputBase extends TransactionInputBase {
	/** Invoice number, at most 40 characters. */
	readonly invoiceNumber: string;
	/** A credit note: the lines and the total line take the other side. Amounts stay positive. */
	readonly creditNote?: boolean | undefined;
	/** Due date, `yyyy-mm-dd`, e.g. the invoice date plus the payment term. */
	readonly dueDate?: string | null | undefined;
	/** At most 50 characters, e.g. a structured reference `+++100/0160/01495+++`. */
	readonly paymentReference?: string | null | undefined;
	/** No warning when the invoice number is already used (`invoicenumber/@raisewarning`). */
	readonly ignoreDuplicateInvoiceWarning?: boolean | undefined;
	/** Description of the total line, at most 40 characters. */
	readonly description?: string | null | undefined;
	/** Comment on the total line, at most 255 characters. */
	readonly comment?: string | null | undefined;
	/**
	 * Free character field of the total line: one character. `N` leaves the invoice out of the direct debit runs
	 * (sales) or payment runs (purchase) of Twinfield.
	 */
	readonly freeChar?: string | null | undefined;
	/** The revenue or costs without VAT; a line without `debitCredit` gets the side of an invoice line. */
	readonly lines: readonly DetailLineInput[];
}

/** How sales and purchase differ. @internal */
export interface InvoiceKind<TInput extends InvoiceTransactionInputBase> {
	readonly name: 'Sales transaction' | 'Purchase transaction';
	/** Side of a detail line of an invoice: credit for sales, debit for purchase. */
	readonly lineSide: DebitCreditSide;
	/** `dim2` of the total line: the customer or supplier. */
	relation(input: TInput): string;
	/** `dim1` of the total line: the accounts receivable or payable account. */
	account(input: TInput): string | null | undefined;
}

/** @internal */
export function invoiceTransactionXml<TInput extends InvoiceTransactionInputBase>(
	input: TInput,
	company: string,
	kind: InvoiceKind<TInput>,
): XmlFragment {
	const relation = checkDimension(`${kind.name} relation (dim2 of the total line)`, kind.relation(input));
	const account = kind.account(input);

	if (input.invoiceNumber === '') {
		throw new TypeError(`A ${kind.name.toLowerCase()} needs an invoice number.`);
	}

	checkMaxLength('Invoice number', input.invoiceNumber, 40);

	return transactionXml(input, company, {
		name: kind.name,
		defaultSide: () => (input.creditNote === true ? opposite(kind.lineSide) : kind.lineSide),
		validate: () => undefined,
		header: () => [
			optionalElement('duedate', optionalXmlDate('Due date', input.dueDate)),
			elementWithAttributes(
				'invoicenumber',
				{ raisewarning: input.ignoreDuplicateInvoiceWarning === true ? 'false' : undefined },
				input.invoiceNumber,
			),
			// The documentation: leave the element out when there is no payment reference.
			optionalElement('paymentreference', optionalText('Payment reference', input.paymentReference, 50)),
		],
		// Credit positive: the total line takes the other side.
		totalLine: (_input, linesTotal) =>
			elementWithAttributes(
				'line',
				{ type: 'total', id: '1' },
				optionalElement(
					'dim1',
					account === null || account === undefined || account === ''
						? undefined
						: checkDimension('Total line dim1', account),
				),
				element('dim2', relation),
				element('debitcredit', linesTotal < 0n ? 'credit' : 'debit'),
				element('value', centsToAmount(linesTotal < 0n ? -linesTotal : linesTotal)),
				optionalElement('description', optionalText('Total line description', input.description, 40)),
				optionalElement('freechar', optionalFreeChar(input.freeChar)),
				optionalElement('comment', optionalText('Total line comment', input.comment, 255)),
			),
	});
}

/**
 * The values a sales and a purchase transaction have in common.
 *
 * @param invoiceSide The side of the total line of an invoice: debit for sales, credit for purchase.
 * @internal
 */
export function invoiceTransactionFromXml(
	transaction: XmlReader,
	organisation: Organisation,
	invoiceSide: DebitCreditSide,
): InvoiceTransactionBase & { readonly dueDate: string | null } {
	const header = transaction.child('header');
	const lines = transactionLinesFromXml(transaction);
	const total = requireInvoiceTotal(transaction, lines);

	return {
		...transactionBaseFromXml(transaction, organisation),
		invoiceNumber: header.string('invoicenumber'),
		dueDate: optionalDate(header, 'duedate'),
		// Left out when the transaction has none.
		paymentReference: optionalString(header, 'paymentreference'),
		total,
		details: lines.details,
		vat: lines.vat,
		creditNote: total.debitCredit !== invoiceSide,
		value: total.debitCredit === invoiceSide ? total.value : negate(total.value),
		paid: total.matchStatus === 'matched',
	};
}

/** The required due date of a sales transaction. @internal */
export function requiredDueDate(transaction: XmlReader): string {
	return requiredDate(transaction.child('header'), 'duedate');
}

/** The values a sales and a purchase transaction to create have in common, from a transaction. @internal */
export function invoiceTransactionToInput(
	transaction: InvoiceTransactionBase & { readonly dueDate: string | null },
): InvoiceTransactionInputBase & { readonly number: number } {
	return {
		...transactionBaseToInput(transaction, transaction.vat),
		number: transaction.number,
		invoiceNumber: transaction.invoiceNumber,
		creditNote: transaction.creditNote,
		dueDate: transaction.dueDate,
		paymentReference: transaction.paymentReference,
		description: transaction.total.description,
		comment: transaction.total.comment,
		freeChar: transaction.total.freeChar,
		lines: transaction.details.map(detailLineToInput),
	};
}

function opposite(side: DebitCreditSide): DebitCreditSide {
	return side === 'debit' ? 'credit' : 'debit';
}

function negate(amount: string): string {
	if (/^0\.00$/.test(amount)) {
		return amount;
	}

	return amount.startsWith('-') ? amount.slice(1) : `-${amount}`;
}
