import { CompanyError } from '../company-error.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { ProcessXmlError } from '../process-xml/process-xml.js';
import type { SalesTransaction } from '../sales-transaction/sales-transaction.js';
import { element } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	type InvoiceTypeSummary,
	mergeSalesInvoice,
	type SalesInvoice,
	type SalesInvoiceCalculation,
	type SalesInvoiceChanges,
	type SalesInvoiceInput,
	SalesInvoiceNotFoundError,
	salesInvoiceCalculationFromXml,
	salesInvoiceFromXml,
	salesInvoiceInput,
	salesInvoiceXml,
} from './sales-invoice.js';

/**
 * Sales invoices of the classic invoicing module: Twinfield makes the invoice from articles, calculates the amounts
 * and VAT, and books the sales transaction when the invoice is final.
 *
 * ```ts
 * const invoices = twinfield.company('1000').salesInvoices;
 * const input = {
 *   invoiceType: 'FACTUUR',
 *   customer: '1000',
 *   paymentMethod: 'bank',
 *   lines: [{ article: '0', description: 'Consultancy November', unitPriceExcl: '950.00', vatCode: 'VH' }],
 * } as const;
 *
 * (await invoices.calculate(input)).totals.valueInc; // nothing saved
 * const invoice = await invoices.create(input); // concept
 * await invoices.update('FACTUUR', invoice.invoiceNumber, { footerText: 'Thank you!' });
 * const final = await invoices.finalize('FACTUUR', invoice.invoiceNumber);
 * const transaction = await invoices.salesTransaction(final); // the VRK booking
 * ```
 *
 * Use a sales transaction instead when your own software makes the invoice. There is no web service for the new
 * invoicing module, and sales invoices can't be deleted through the API. Twinfield refusals are thrown as
 * `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/sales-invoices/
 */
export class SalesInvoiceResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * @throws RangeError When the invoice number is not a whole number of 1 or more.
	 * @throws SalesInvoiceNotFoundError When there is no such invoice, or no such invoice type.
	 */
	async get(invoiceType: string, invoiceNumber: number, signal?: AbortSignal): Promise<SalesInvoice> {
		if (!Number.isSafeInteger(invoiceNumber) || invoiceNumber < 1) {
			throw new RangeError(`Sales invoice number must be 1 or more, ${invoiceNumber} given.`);
		}

		const request = element(
			'read',
			element('type', 'salesinvoice'),
			element('office', this.#companyCode()),
			element('code', invoiceType),
			element('invoicenumber', String(invoiceNumber)),
		);

		try {
			const result = await this.#twinfield.processXml(request, signal);

			return salesInvoiceFromXml(result.reader(), await this.#twinfield.organisation(signal));
		} catch (error) {
			if (error instanceof ProcessXmlError) {
				throw SalesInvoiceNotFoundError.fromProcessXml(error, invoiceType, invoiceNumber) ?? error;
			}

			throw error;
		}
	}

	/** The invoice, or `undefined` when it does not exist. */
	async find(invoiceType: string, invoiceNumber: number, signal?: AbortSignal): Promise<SalesInvoice | undefined> {
		try {
			return await this.get(invoiceType, invoiceNumber, signal);
		} catch (error) {
			if (error instanceof SalesInvoiceNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates a new invoice; Twinfield gives it the next number of the invoice type.
	 *
	 * @throws TypeError When the input has an invoice number: use `update()`.
	 */
	async create(invoice: SalesInvoiceInput, signal?: AbortSignal): Promise<SalesInvoice> {
		if (invoice.invoiceNumber !== undefined) {
			throw new TypeError(
				`Sales invoice ${invoice.invoiceType} ${invoice.invoiceNumber} already has a number: use update() to change it.`,
			);
		}

		return this.save(invoice, signal);
	}

	/**
	 * Changes a concept invoice. Reads first: a value you leave out keeps its current value, and the lines keep their
	 * IDs; `lines` replaces all lines.
	 *
	 * @throws SalesInvoiceNotFoundError When there is no invoice with this number.
	 * @throws TypeError When the invoice is final.
	 */
	async update(
		invoiceType: string,
		invoiceNumber: number,
		changes: SalesInvoiceChanges,
		signal?: AbortSignal,
	): Promise<SalesInvoice> {
		return this.save(mergeSalesInvoice(await this.get(invoiceType, invoiceNumber, signal), changes), signal);
	}

	/**
	 * Creates the invoice, or updates it when the input has a number (one request, no check). Twinfield returns the
	 * saved invoice, with its number and amounts.
	 */
	async save(invoice: SalesInvoiceInput, signal?: AbortSignal): Promise<SalesInvoice> {
		const result = await this.#twinfield.processXml(salesInvoiceXml(invoice, this.#companyCode()), signal);

		return salesInvoiceFromXml(result.reader(), await this.#twinfield.organisation(signal));
	}

	/** Checks and calculates the invoice without saving it (`calculateonly="true"`). */
	async calculate(invoice: SalesInvoiceInput, signal?: AbortSignal): Promise<SalesInvoiceCalculation> {
		const result = await this.#twinfield.processXml(salesInvoiceXml(invoice, this.#companyCode(), true), signal);

		return salesInvoiceCalculationFromXml(result.reader());
	}

	/**
	 * Makes a concept invoice final: it can no longer be changed, and Twinfield books the sales transaction.
	 *
	 * @throws SalesInvoiceNotFoundError When there is no invoice with this number.
	 * @throws TypeError When the invoice is already final.
	 */
	async finalize(invoiceType: string, invoiceNumber: number, signal?: AbortSignal): Promise<SalesInvoice> {
		const current = await this.get(invoiceType, invoiceNumber, signal);

		return this.save({ ...salesInvoiceInput(current), status: 'final' }, signal);
	}

	/**
	 * The sales transaction Twinfield booked for a final invoice.
	 *
	 * @throws TypeError When the invoice is a concept: it is not booked yet.
	 */
	async salesTransaction(invoice: SalesInvoice, signal?: AbortSignal): Promise<SalesTransaction> {
		if (invoice.transaction === null) {
			throw new TypeError(
				`Sales invoice ${invoice.invoiceType} ${invoice.invoiceNumber} is ${invoice.status}: only a final invoice has a sales transaction.`,
			);
		}

		return this.#twinfield.salesTransactions.get(invoice.transaction.dayBook, invoice.transaction.number, signal);
	}

	/** Invoice types of the company by code and name, Finder type `INV`. */
	invoiceTypes(pattern = '*'): CodeNameSearch<InvoiceTypeSummary> {
		const query = this.#twinfield.finder(FinderType.InvoiceTypes).pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('invoice type'));
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Sales invoices belong to a company: use company('1000') first.");
		}

		return code;
	}
}
