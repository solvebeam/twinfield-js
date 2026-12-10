import { toDateTime } from '../dates.js';
import { TwinfieldError, UnexpectedResponseError } from '../errors.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { DimensionReference } from '../office/office.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import { formatPeriod, type Period, type PeriodInput, parsePeriod, toPeriod } from '../period/period.js';
import type { ProcessXmlError } from '../process-xml/process-xml.js';
import { localName } from '../process-xml/xml-node.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import {
	optionalAmount,
	optionalDate,
	type Performance,
	type PerformanceType,
	performanceFromXml,
	requiredDate,
	requiredDimension,
} from '../transaction/transaction.js';
import { amountToCents, centsToAmount, checkCode, checkMaxLength, checkVatCode, toAmount } from '../values.js';

/** Status of a sales invoice. `default` is only returned when reading; save an invoice as `concept` or `final`. */
export type SalesInvoiceStatus = 'default' | 'concept' | 'final';

/** Payment method of a sales invoice; `documentsAgainstAcceptance` is `da` in Twinfield. */
export type PaymentMethod = 'cash' | 'bank' | 'cheque' | 'cashOnDelivery' | 'documentsAgainstAcceptance';

const WIRE_PAYMENT_METHODS = ['cash', 'bank', 'cheque', 'cashondelivery', 'da'] as const;

const PAYMENT_METHODS: Readonly<Record<(typeof WIRE_PAYMENT_METHODS)[number], PaymentMethod>> = {
	cash: 'cash',
	bank: 'bank',
	cheque: 'cheque',
	cashondelivery: 'cashOnDelivery',
	da: 'documentsAgainstAcceptance',
};

const WIRE_PAYMENT_METHOD: Readonly<Record<PaymentMethod, string>> = {
	cash: 'cash',
	bank: 'bank',
	cheque: 'cheque',
	cashOnDelivery: 'cashondelivery',
	documentsAgainstAcceptance: 'da',
};

/** A line of a sales invoice: an article with its quantity and price, and the amounts Twinfield calculated. */
export interface SalesInvoiceLine {
	readonly id: number;
	/** Article (item) code; `0` is the one-off item, `-` a text line. */
	readonly article: string;
	readonly subArticle: string;
	/** E.g. `'1'` or `'2.00'`, as Twinfield returns it. */
	readonly quantity: string;
	/** Number of units per quantity. */
	readonly units: number;
	/** Price per unit without VAT; `null` for an invoice type with prices including VAT. */
	readonly unitPriceExcl: string | null;
	/** Price per unit with VAT; `null` for an invoice type with prices excluding VAT. */
	readonly unitPriceInc: string | null;
	readonly vatCode: string;
	readonly allowDiscountOrPremium: boolean;
	/** The text you entered for a one-off item, otherwise the name of the article. */
	readonly description: string;
	/** Only for ICT VAT codes; `null` when not set up on the invoice type. */
	readonly performance: Performance | null;
	/** Free text fields of the invoice type; `null` when empty. */
	readonly freeText1: string | null;
	readonly freeText2: string | null;
	readonly freeText3: string | null;
	/** The general ledger account Twinfield books the line on. */
	readonly dim1: DimensionReference;
	readonly valueExcl: string;
	readonly vatValue: string;
	readonly valueInc: string;
}

/** Totals of a sales invoice, calculated by Twinfield. */
export interface SalesInvoiceTotals {
	readonly valueExcl: string;
	readonly valueInc: string;
	/** The VAT: `valueInc` minus `valueExcl`. */
	readonly vat: string;
}

/** VAT per VAT code of a sales invoice, calculated by Twinfield. */
export interface SalesInvoiceVatLine {
	readonly vatCode: string;
	/** `null` when Twinfield gives none. */
	readonly vatName: string | null;
	readonly vatValue: string;
	/** Only for ICT VAT codes. */
	readonly performance: Performance | null;
}

/** The sales transaction Twinfield booked for a final invoice (`<financials>`). */
export interface SalesInvoiceTransaction {
	/** E.g. `VRK`. */
	readonly dayBook: string;
	readonly number: number;
}

/** What a sales invoice would come to, from `calculate()`. Nothing is saved, so there is no invoice number. */
export interface SalesInvoiceCalculation {
	/** At least one. */
	readonly lines: readonly SalesInvoiceLine[];
	readonly totals: SalesInvoiceTotals;
	readonly vatLines: readonly SalesInvoiceVatLine[];
}

/**
 * A sales invoice of the classic invoicing module. A final invoice has the sales transaction Twinfield booked; only a
 * concept invoice can be changed.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/sales-invoices/
 */
export interface SalesInvoice extends SalesInvoiceCalculation {
	readonly company: CompanyReference;
	/** E.g. `FACTUUR`. */
	readonly invoiceType: string;
	/** Given by Twinfield from the invoice type. */
	readonly invoiceNumber: number;
	/** `yyyy-mm-dd`. */
	readonly invoiceDate: string;
	readonly dueDate: string;
	/** `null` when the performance date is not set up on the invoice header. */
	readonly performanceDate: string | null;
	/** Bank code, e.g. `BNK`. */
	readonly bank: string;
	/** Customer code, e.g. `1000`. */
	readonly customer: string;
	readonly period: Period;
	readonly currency: string;
	readonly status: SalesInvoiceStatus;
	readonly paymentMethod: PaymentMethod;
	readonly invoiceAddressNumber: number;
	readonly deliveryAddressNumber: number;
	/** `null` when empty. */
	readonly headerText: string | null;
	readonly footerText: string | null;
	/** Only for a final invoice. */
	readonly transaction: SalesInvoiceTransaction | null;
}

/** An invoice type of the Finder (`INV`), e.g. `FACTUUR`. */
export type InvoiceTypeSummary = CodeNameSummary;

/**
 * A sales invoice line to save. With an article, Twinfield takes the price, VAT code and account of the article; with
 * the one-off item `0`, give a `description` and a price.
 */
export interface SalesInvoiceLineInput {
	/** Line ID of an existing line, so an update changes it; new lines get the next free IDs. */
	readonly id?: number | undefined;
	/** Article code, e.g. `510`; `0` for the one-off item, `-` for a text line. */
	readonly article: string;
	readonly subArticle?: string | null | undefined;
	/** E.g. `'2'` or `'1.5'`; negative for a credit line. Default `'1'`. */
	readonly quantity?: string | number | undefined;
	readonly units?: number | undefined;
	/** For an invoice type with prices excluding VAT; only when the price of the article may be changed. */
	readonly unitPriceExcl?: string | undefined;
	/** For an invoice type with prices including VAT. Not together with `unitPriceExcl`. */
	readonly unitPriceInc?: string | undefined;
	readonly vatCode?: string | undefined;
	readonly allowDiscountOrPremium?: boolean | undefined;
	/** Only for the one-off item `0` and the text line `-`; at most 110 characters. */
	readonly description?: string | undefined;
	/** For an ICT VAT code: Twinfield takes the country and VAT number of the customer. */
	readonly performance?: { readonly type: PerformanceType; readonly date?: string | undefined } | undefined;
	/** Free text fields of the invoice type; at most 36 characters each. */
	readonly freeText1?: string | null | undefined;
	readonly freeText2?: string | null | undefined;
	readonly freeText3?: string | null | undefined;
	/** General ledger account for the one-off item, when the invoice type allows it. */
	readonly dim1?: string | undefined;
}

/**
 * A sales invoice to create, update or calculate. Values you leave out are not sent: Twinfield takes the defaults of
 * the customer and the invoice type.
 */
export interface SalesInvoiceInput {
	/** E.g. `FACTUUR`; see `salesInvoices.invoiceTypes()`. */
	readonly invoiceType: string;
	/** Customer code, e.g. `1000`. */
	readonly customer: string;
	/** Only to update an existing concept invoice. */
	readonly invoiceNumber?: number | undefined;
	/** Default `concept`; `final` books the sales transaction at once. */
	readonly status?: 'concept' | 'final' | undefined;
	/** `yyyy-mm-dd`; default today. */
	readonly invoiceDate?: string | undefined;
	/** Default from the payment terms. */
	readonly dueDate?: string | undefined;
	/** Only when set up on the invoice header. */
	readonly performanceDate?: string | undefined;
	readonly bank?: string | undefined;
	/** E.g. `'2026/11'`. */
	readonly period?: PeriodInput | undefined;
	/** `false` to suppress the warning that the invoice date is outside the period. */
	readonly periodRaiseWarning?: boolean | undefined;
	readonly currency?: string | undefined;
	readonly paymentMethod?: PaymentMethod | undefined;
	readonly invoiceAddressNumber?: number | undefined;
	readonly deliveryAddressNumber?: number | undefined;
	readonly headerText?: string | undefined;
	readonly footerText?: string | undefined;
	/** At least one. */
	readonly lines: readonly SalesInvoiceLineInput[];
	/** `false` to save without warnings (`raisewarning="false"`). */
	readonly raiseWarning?: boolean | undefined;
}

/** Changes to a concept invoice for `update()`. A value you leave out keeps its current value; `lines` replaces all. */
export type SalesInvoiceChanges = {
	readonly [K in Exclude<keyof SalesInvoiceInput, 'invoiceType' | 'invoiceNumber'>]?: SalesInvoiceInput[K];
};

/** The sales invoice does not exist in the company, or the invoice type does not exist. */
export class SalesInvoiceNotFoundError extends TwinfieldError {
	override name = 'SalesInvoiceNotFoundError';

	readonly invoiceType: string;
	readonly invoiceNumber: number;
	/** The message of Twinfield, in the language of the user. */
	readonly reason: string;

	constructor(invoiceType: string, invoiceNumber: number, reason: string, options?: ErrorOptions) {
		super(`Sales invoice ${invoiceType} ${invoiceNumber} not found: ${reason}`, options);
		this.invoiceType = invoiceType;
		this.invoiceNumber = invoiceNumber;
		this.reason = reason;
	}

	/**
	 * The not-found error when Twinfield refused a read because the invoice does not exist, or `undefined` for any
	 * other error. Twinfield then answers with an empty root element with one error:
	 * `<salesinvoice msgtype="error" msg="Factuur 999999999 van type FACTUUR bestaat niet." result="0"/>`. The
	 * message is in the language of the user, so the structure decides, not the text.
	 *
	 * @internal
	 */
	static fromProcessXml(
		error: ProcessXmlError,
		invoiceType: string,
		invoiceNumber: number,
	): SalesInvoiceNotFoundError | undefined {
		const errors = error.result.errors();
		const [first] = errors;

		if (
			localName(error.result.root) !== 'salesinvoice' ||
			errors.length !== 1 ||
			first?.path !== 'salesinvoice' ||
			error.result.reader().nullableChild('header') !== null
		) {
			return undefined;
		}

		return new SalesInvoiceNotFoundError(invoiceType, invoiceNumber, first.text, { cause: error });
	}
}

/** Whether the line has the one-off item `0`. */
export function isOneOffLine(line: { readonly article: string }): boolean {
	return line.article === '0';
}

/**
 * The input with all values and lines of a concept invoice, to change and save. The lines keep their ID, so an update
 * changes them instead of adding them again.
 *
 * @throws TypeError When the invoice is final: Twinfield can't change it anymore.
 */
export function salesInvoiceInput(invoice: SalesInvoice): SalesInvoiceInput {
	if (invoice.status === 'final') {
		throw new TypeError(
			`Sales invoice ${invoice.invoiceType} ${invoice.invoiceNumber} is final: only concept invoices can be changed.`,
		);
	}

	return {
		invoiceType: invoice.invoiceType,
		invoiceNumber: invoice.invoiceNumber,
		customer: invoice.customer,
		invoiceDate: invoice.invoiceDate,
		dueDate: invoice.dueDate,
		...(invoice.performanceDate === null ? {} : { performanceDate: invoice.performanceDate }),
		bank: invoice.bank,
		period: invoice.period,
		currency: invoice.currency,
		paymentMethod: invoice.paymentMethod,
		invoiceAddressNumber: invoice.invoiceAddressNumber,
		deliveryAddressNumber: invoice.deliveryAddressNumber,
		...(invoice.headerText === null ? {} : { headerText: invoice.headerText }),
		...(invoice.footerText === null ? {} : { footerText: invoice.footerText }),
		lines: invoice.lines.map(salesInvoiceLineInput),
	};
}

/**
 * The input of a line you read, with its ID. The description and the general ledger account are only kept for the
 * one-off item: Twinfield takes them from the article otherwise.
 */
export function salesInvoiceLineInput(line: SalesInvoiceLine): SalesInvoiceLineInput {
	return {
		id: line.id,
		article: line.article,
		subArticle: line.subArticle,
		quantity: line.quantity,
		units: line.units,
		...(line.unitPriceExcl === null ? {} : { unitPriceExcl: line.unitPriceExcl }),
		...(line.unitPriceInc === null ? {} : { unitPriceInc: line.unitPriceInc }),
		vatCode: line.vatCode,
		allowDiscountOrPremium: line.allowDiscountOrPremium,
		...(hasOwnDescription(line.article) ? { description: line.description } : {}),
		...(line.performance === null
			? {}
			: {
					performance: {
						type: line.performance.type,
						...(line.performance.date === null ? {} : { date: line.performance.date }),
					},
				}),
		freeText1: line.freeText1,
		freeText2: line.freeText2,
		freeText3: line.freeText3,
		...(isOneOffLine(line) ? { dim1: line.dim1.code } : {}),
	};
}

/**
 * The input with the changes.
 *
 * @internal
 */
export function mergeSalesInvoice(current: SalesInvoice, changes: SalesInvoiceChanges): SalesInvoiceInput {
	const merged: Record<string, unknown> = { ...salesInvoiceInput(current) };

	for (const [key, value] of Object.entries(changes)) {
		if (value !== undefined) {
			merged[key] = value;
		}
	}

	return merged as unknown as SalesInvoiceInput;
}

function hasOwnDescription(article: string): boolean {
	return article === '0' || article === '-';
}

const QUANTITY = /^-?\d+(?:\.\d+)?$/;

/**
 * The `<salesinvoice>` request.
 *
 * @param calculateOnly `true` to only check and calculate it (`calculateonly="true"`).
 * @throws TypeError When a value is invalid, e.g. no lines.
 * @throws RangeError When a number is below 1.
 * @internal
 */
export function salesInvoiceXml(invoice: SalesInvoiceInput, company: string, calculateOnly = false): XmlFragment {
	checkCode(invoice.invoiceType);
	checkCode(invoice.customer);

	for (const code of [invoice.bank, invoice.currency]) {
		if (code !== undefined) {
			checkCode(code);
		}
	}

	positive('Sales invoice number', invoice.invoiceNumber);
	positive('Sales invoice invoice address number', invoice.invoiceAddressNumber);
	positive('Sales invoice delivery address number', invoice.deliveryAddressNumber);

	if ((invoice.status as string | undefined) === 'default') {
		throw new TypeError('Twinfield only returns status default: save an invoice as concept or final.');
	}

	if (invoice.lines.length === 0) {
		throw new TypeError('A sales invoice needs at least one line.');
	}

	const attributes: Record<string, string> = {};

	if (calculateOnly) {
		attributes.calculateonly = 'true';
	}

	if (invoice.raiseWarning === false) {
		attributes.raisewarning = 'false';
	}

	// Existing lines keep their ID; new lines get the next free IDs.
	let nextId = Math.max(0, ...invoice.lines.map((line) => line.id ?? 0)) + 1;
	const optional = (name: string, value: string | number | undefined): XmlFragment | undefined =>
		value === undefined ? undefined : element(name, String(value));

	return elementWithAttributes(
		'salesinvoice',
		attributes,
		element(
			'header',
			element('office', company),
			element('invoicetype', invoice.invoiceType),
			optional('invoicedate', date('Invoice date', invoice.invoiceDate)),
			optional('duedate', date('Due date', invoice.dueDate)),
			optional('performancedate', date('Performance date', invoice.performanceDate)),
			optional('bank', invoice.bank),
			element('customer', invoice.customer),
			invoice.period === undefined
				? undefined
				: elementWithAttributes(
						'period',
						invoice.periodRaiseWarning === false ? { raisewarning: 'false' } : {},
						formatPeriod(toPeriod(invoice.period)),
					),
			optional('currency', invoice.currency),
			optional('invoicenumber', invoice.invoiceNumber),
			element('status', invoice.status ?? 'concept'),
			optional(
				'paymentmethod',
				invoice.paymentMethod === undefined ? undefined : WIRE_PAYMENT_METHOD[invoice.paymentMethod],
			),
			optional('invoiceaddressnumber', invoice.invoiceAddressNumber),
			optional('deliveraddressnumber', invoice.deliveryAddressNumber),
			optional('headertext', invoice.headerText),
			optional('footertext', invoice.footerText),
		),
		element('lines', ...invoice.lines.map((line) => lineXml(line, line.id ?? nextId++))),
	);
}

function lineXml(line: SalesInvoiceLineInput, id: number): XmlFragment {
	// Article codes are not limited to A-Z, 0-9, _, - and +: the documentation has sub-article `501.01`.
	articleCode('article', line.article);

	if (line.subArticle !== undefined && line.subArticle !== null) {
		articleCode('sub-article', line.subArticle);
	}

	positive('Sales invoice line id', line.id);
	positive('Sales invoice line units', line.units);

	const quantity = String(line.quantity ?? '1');

	if (!QUANTITY.test(quantity)) {
		throw new TypeError(`"${quantity}" is not a quantity, e.g. "2" or "1.5".`);
	}

	if (line.unitPriceExcl !== undefined && line.unitPriceInc !== undefined) {
		throw new TypeError(
			'A sales invoice line has a unit price excluding or including VAT, not both: the invoice type decides which.',
		);
	}

	if (line.vatCode !== undefined) {
		checkVatCode(line.vatCode);
	}

	if (line.description !== undefined) {
		if (!hasOwnDescription(line.article)) {
			throw new TypeError(
				`A description is only allowed for the one-off item 0 or -, not for article ${line.article}: Twinfield takes the name of the article.`,
			);
		}

		checkMaxLength('Sales invoice line description', line.description, 110);
	}

	const freeTexts = [line.freeText1, line.freeText2, line.freeText3];

	freeTexts.forEach((freeText, index) => {
		checkMaxLength(`Sales invoice line free text ${index + 1}`, freeText ?? '', 36);
	});

	if (line.dim1 !== undefined) {
		checkCode(line.dim1);
	}

	const performance = line.performance;
	const performanceDate = date('Performance date', performance?.date);

	if (performance?.type === 'goods' && performanceDate !== undefined) {
		throw new TypeError('A performance date is only allowed for services.');
	}

	const optional = (name: string, value: string | number | undefined | null): XmlFragment | undefined =>
		value === undefined || value === null || value === '' ? undefined : element(name, String(value));

	return elementWithAttributes(
		'line',
		{ id: String(id) },
		element('article', line.article),
		optional('subarticle', line.subArticle),
		element('quantity', quantity),
		optional('units', line.units),
		optional('unitspriceexcl', line.unitPriceExcl === undefined ? undefined : toAmount(line.unitPriceExcl)),
		optional('unitspriceinc', line.unitPriceInc === undefined ? undefined : toAmount(line.unitPriceInc)),
		optional('vatcode', line.vatCode),
		optional(
			'allowdiscountorpremium',
			line.allowDiscountOrPremium === undefined ? undefined : String(line.allowDiscountOrPremium),
		),
		optional('description', line.description),
		optional('performancedate', performanceDate),
		optional('performancetype', performance?.type),
		...freeTexts.map((freeText, index) => optional(`freetext${index + 1}`, freeText)),
		optional('dim1', line.dim1),
	);
}

function articleCode(what: string, code: string): void {
	if (code === '') {
		throw new TypeError(`Sales invoice line ${what} must be 1 to 16 characters, "" given.`);
	}

	checkMaxLength(`Sales invoice line ${what}`, code, 16);
}

/** `yyyy-mm-dd` (a time is cut off) as `yyyymmdd`. */
function date(what: string, value: string | undefined): string | undefined {
	return value === undefined ? undefined : toDateTime(value, what).slice(0, 10).replaceAll('-', '');
}

function positive(what: string, value: number | undefined): void {
	if (value !== undefined && (!Number.isSafeInteger(value) || value < 1)) {
		throw new RangeError(`${what} must be 1 or more, ${value} given.`);
	}
}

/**
 * From the `<salesinvoice>` element of a read or save response.
 *
 * @internal
 */
export function salesInvoiceFromXml(invoice: XmlReader, organisation: Organisation): SalesInvoice {
	const header = invoice.child('header');
	const status = header.enum('status', ['default', 'concept', 'final']);
	// Only a final invoice has <financials>.
	const financials = invoice.nullableChild('financials');
	const invoiceType = header.string('invoicetype');
	const invoiceNumber = header.int('invoicenumber');

	if (invoiceNumber < 1) {
		throw header.child('invoicenumber').invalid('an invoice number of 1 or more');
	}

	if ((status === 'final') !== (financials !== null)) {
		throw new UnexpectedResponseError(
			`Sales invoice ${invoiceType} ${invoiceNumber} is ${status} ${financials === null ? 'without' : 'with'} a sales transaction: only a final invoice has one.`,
		);
	}

	const periodElement = header.child('period');
	let period: Period;

	try {
		period = parsePeriod(periodElement.text());
	} catch {
		throw periodElement.invalid('a period yyyy/pp');
	}

	return {
		company: { organisation, code: header.string('office') },
		invoiceType,
		invoiceNumber,
		invoiceDate: requiredDate(header, 'invoicedate'),
		dueDate: requiredDate(header, 'duedate'),
		// Left out when not set up on the invoice header.
		performanceDate: optionalDate(header, 'performancedate'),
		bank: header.string('bank'),
		customer: header.string('customer'),
		period,
		currency: header.string('currency'),
		status,
		paymentMethod: PAYMENT_METHODS[header.enum('paymentmethod', WIRE_PAYMENT_METHODS)],
		invoiceAddressNumber: header.int('invoiceaddressnumber'),
		deliveryAddressNumber: header.int('deliveraddressnumber'),
		// Empty when no text is entered.
		headerText: header.nullableString('headertext'),
		footerText: header.nullableString('footertext'),
		...salesInvoiceCalculationFromXml(invoice),
		transaction: financials === null ? null : { dayBook: financials.string('code'), number: financials.int('number') },
	};
}

/**
 * From the `<salesinvoice>` element of a `calculateonly` response.
 *
 * @internal
 */
export function salesInvoiceCalculationFromXml(invoice: XmlReader): SalesInvoiceCalculation {
	const lines = invoice.child('lines').list('line').map(lineFromXml);

	if (lines.length === 0) {
		throw new UnexpectedResponseError(`${invoice.path}/lines has no <line>.`);
	}

	const totals = invoice.child('totals');
	const valueExcl = totals.amount('valueexcl');
	const valueInc = totals.amount('valueinc');

	return {
		lines,
		totals: { valueExcl, valueInc, vat: centsToAmount(amountToCents(valueInc) - amountToCents(valueExcl)) },
		vatLines: invoice
			.child('vatlines')
			.list('vatline')
			.map((vatLine) => {
				const vatCode = vatLine.child('vatcode');
				const name = vatCode.hasAttribute('name') ? vatCode.attribute('name') : '';

				return {
					vatCode: vatLine.string('vatcode'),
					vatName: name === '' ? null : name,
					vatValue: vatLine.amount('vatvalue'),
					performance: performanceFromXml(vatLine),
				};
			}),
	};
}

function lineFromXml(line: XmlReader): SalesInvoiceLine {
	const quantity = line.child('quantity');

	if (!QUANTITY.test(quantity.text())) {
		throw quantity.invalid('a quantity');
	}

	// Twinfield returns the price of the kind the invoice type uses, and leaves out the other.
	const unitPriceExcl = optionalAmount(line, 'unitspriceexcl');
	const unitPriceInc = optionalAmount(line, 'unitspriceinc');

	if ((unitPriceExcl === null) === (unitPriceInc === null)) {
		throw new UnexpectedResponseError(
			`${line.path} must have a unit price excluding or including VAT, not both or none.`,
		);
	}

	return {
		id: line.intAttribute('id'),
		article: line.string('article'),
		subArticle: line.string('subarticle'),
		quantity: quantity.text(),
		units: line.int('units'),
		unitPriceExcl,
		unitPriceInc,
		vatCode: line.string('vatcode'),
		allowDiscountOrPremium: line.bool('allowdiscountorpremium'),
		description: line.string('description'),
		performance: performanceFromXml(line),
		// Free text fields are empty when not filled in.
		freeText1: line.nullableString('freetext1'),
		freeText2: line.nullableString('freetext2'),
		freeText3: line.nullableString('freetext3'),
		dim1: requiredDimension(line, 'dim1'),
		valueExcl: line.amount('valueexcl'),
		vatValue: line.amount('vatvalue'),
		valueInc: line.amount('valueinc'),
	};
}
