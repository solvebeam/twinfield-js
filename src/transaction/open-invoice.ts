import { UnexpectedResponseError } from '../errors.js';
import { CodeNameSearch, type CodeNameSearchResult } from '../finder/code-name-search.js';
import type { FinderQuery } from '../finder/finder.js';
import type { CompanyReference } from '../organisation.js';
import { toAmount } from '../values.js';
import type { DebitCreditSide } from './transaction.js';
import { checkDimension } from './transaction-input.js';

/**
 * An open (unpaid) invoice in the results of Finder `IVT`: a sales or a purchase invoice. The Finder gives no day book
 * or transaction number: use the invoice number and the customer or supplier, e.g. to match a payment.
 */
export interface OpenInvoice {
	/** The company the Finder searched in, with its organisation. */
	readonly company: CompanyReference;
	readonly invoiceNumber: string;
	/** The open (outstanding) amount, positive: `10.00` for a partly paid invoice of 15.00. */
	readonly amount: string;
	/** Code of the customer or supplier. */
	readonly relation: string;
	/** Name of the customer or supplier. */
	readonly relationName: string;
	/**
	 * The side as the Finder gives it, the opposite of the total line of the invoice: credit for a sales invoice, debit
	 * for a purchase invoice. Credit notes the other way round.
	 */
	readonly debitCredit: DebitCreditSide;
}

/**
 * From a Finder row; columns: invoice number, amount, customer or supplier code, name, debit/credit (`D` or `C`).
 *
 * @internal
 */
export function openInvoiceFromRow(row: string[], index: number, company: CompanyReference): OpenInvoice {
	const invalid = (problem: string): UnexpectedResponseError =>
		new UnexpectedResponseError(`Finder open invoice row ${index}: ${problem}: ${JSON.stringify(row)}.`);

	if (row.length !== 5) {
		throw invalid('expected 5 columns');
	}

	const [invoiceNumber = '', amount = '', relation = '', relationName = '', side = ''] = row;

	if (invoiceNumber === '' || relation === '') {
		throw invalid('no invoice number or relation');
	}

	if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) {
		throw invalid('the amount is not a positive amount');
	}

	if (side !== 'D' && side !== 'C') {
		throw invalid('debit/credit is not D or C');
	}

	return {
		company,
		invoiceNumber,
		amount: toAmount(amount),
		relation,
		relationName,
		debitCredit: side === 'D' ? 'debit' : 'credit',
	};
}

/**
 * A search for open (unpaid) invoices, Finder type `IVT`. Immutable: every method returns a new search. Async
 * iterable:
 *
 * ```ts
 * const page = await twinfield.company('1000').salesTransactions.openInvoices().customer('1000').get();
 *
 * for await (const invoice of twinfield.company('1000').salesTransactions.openInvoices().pattern('2026-*')) {
 *   console.log(invoice.invoiceNumber, invoice.amount);
 * }
 * ```
 *
 * The Finder gives open sales and purchase invoices together: `customer()`, `supplier()` or `dim1()` narrows it down.
 */
export class OpenInvoiceSearch implements AsyncIterable<OpenInvoice> {
	readonly #search: CodeNameSearch<OpenInvoice>;

	private constructor(search: CodeNameSearch<OpenInvoice>) {
		this.#search = search;
	}

	/** @internal */
	static of(query: FinderQuery): OpenInvoiceSearch {
		return new OpenInvoiceSearch(CodeNameSearch.forCompany(query, openInvoiceFromRow));
	}

	/**
	 * Search pattern on customer or supplier code, name, outstanding amount and invoice number; `*` matches anything,
	 * `?` one character. Default `*`.
	 */
	pattern(pattern: string): OpenInvoiceSearch {
		return new OpenInvoiceSearch(this.#search.pattern(pattern));
	}

	/** Only invoices of this customer: Finder option `dim2`. */
	customer(code: string): OpenInvoiceSearch {
		return this.#option('dim2', checkDimension('Customer', code));
	}

	/** Only invoices of this supplier: Finder option `dim2`. */
	supplier(code: string): OpenInvoiceSearch {
		return this.#option('dim2', checkDimension('Supplier', code));
	}

	/**
	 * Only invoices on this accounts receivable (e.g. `1300`) or payable (e.g. `1600`) account: Finder option `dim1`.
	 * This leaves out the invoices of the other kind.
	 */
	dim1(code: string): OpenInvoiceSearch {
		return this.#option('dim1', checkDimension('Account', code));
	}

	/** Only invoices with this original amount: Finder option `value`. */
	value(value: string): OpenInvoiceSearch {
		return this.#option('value', toAmount(value));
	}

	/** Only invoices with this outstanding amount: Finder option `openvalue`. */
	openValue(value: string): OpenInvoiceSearch {
		return this.#option('openvalue', toAmount(value));
	}

	/** Results per page (default 100). */
	limit(limit: number): OpenInvoiceSearch {
		return new OpenInvoiceSearch(this.#search.limit(limit));
	}

	/** Number of results to skip (default 0). */
	offset(offset: number): OpenInvoiceSearch {
		return new OpenInvoiceSearch(this.#search.offset(offset));
	}

	/** One page. */
	get(signal?: AbortSignal): Promise<CodeNameSearchResult<OpenInvoice>> {
		return this.#search.get(signal);
	}

	/** All invoices from the offset on, fetched page by page while you iterate. */
	all(signal?: AbortSignal): AsyncGenerator<OpenInvoice, void, undefined> {
		return this.#search.all(signal);
	}

	toArray(signal?: AbortSignal): Promise<OpenInvoice[]> {
		return this.#search.toArray(signal);
	}

	/** The number of matches, with a request for a single row. */
	count(signal?: AbortSignal): Promise<number> {
		return this.#search.count(signal);
	}

	[Symbol.asyncIterator](): AsyncIterator<OpenInvoice> {
		return this.all();
	}

	#option(name: string, value: string): OpenInvoiceSearch {
		return new OpenInvoiceSearch(this.#search.option(name, value));
	}
}
