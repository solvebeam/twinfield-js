import { UnexpectedResponseError } from '../errors.js';
import type { DimensionReference } from '../office/office.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import { type Period, parsePeriod } from '../period/period.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { amountToCents, centsToAmount } from '../values.js';

/** Side of a transaction line. Amounts are positive; this gives the direction. */
export type DebitCreditSide = 'debit' | 'credit';

/**
 * Whether a transaction is provisional or final: `destiny` in a request, `location` in a response (`temporary` or
 * `final`). Only provisional transactions can be changed, posted or deleted.
 */
export type TransactionStatus = 'provisional' | 'final';

/** Payment status of a transaction line (`matchstatus`). */
export type MatchStatus =
	/** Open: can still be matched, e.g. an unpaid invoice. */
	| 'available'
	| 'matched'
	| 'proposed'
	/** A line on an account that is not matched, such as a profit and loss account. */
	| 'notMatchable';

/** Performance type of a line with an ICT VAT code (intra-community supplies). */
export type PerformanceType = 'services' | 'goods';

/** Performance details of a line with an ICT VAT code. */
export interface Performance {
	readonly type: PerformanceType;
	/** ISO country code, e.g. `DE`; `EL` for Greece and `XI` for Northern Ireland. `null` when not set. */
	readonly country: string | null;
	readonly vatNumber: string | null;
	/** `yyyy-mm-dd`; only for services. */
	readonly date: string | null;
}

/** A line of another transaction in a match set, e.g. the invoice a payment paid. */
export interface MatchLine {
	/** Day book (transaction type) code, e.g. `VRK`. */
	readonly dayBook: string;
	readonly number: number;
	/** Line ID within that transaction. */
	readonly line: number;
	readonly matchValue: string;
}

/** Lines that are matched with each other, e.g. a payment and the invoice it paid. */
export interface MatchSet {
	/** `null` when Twinfield leaves the status out. */
	readonly status: TransactionStatus | null;
	readonly matchDate: string;
	readonly matchValue: string;
	readonly lines: readonly MatchLine[];
}

/** What every line of a transaction response has. Amounts are strings with two decimals. */
interface LineBase {
	readonly id: number;
	/** `dim1`: a balance sheet or profit and loss account. */
	readonly dim1: DimensionReference;
	readonly debitCredit: DebitCreditSide;
	/** In the currency of the transaction; positive, `debitCredit` gives the side. */
	readonly value: string;
	/** In the base currency of the company. */
	readonly baseValue: string;
	/** Exchange rate from the transaction currency to the base currency, e.g. `1` or `1.084500000`. */
	readonly rate: string;
	/** In the reporting currency; `null` when the company has none. */
	readonly repValue: string | null;
	readonly repRate: string | null;
	readonly description: string | null;
	readonly matchStatus: MatchStatus;
	readonly freeChar: string | null;
	readonly comment: string | null;
}

/** A detail line (`type="detail"`): what the money is for, without VAT. */
export interface DetailLine extends LineBase {
	/** `dim2`: customer, supplier or cost center. */
	readonly dim2: DimensionReference | null;
	/** `dim3`: project or asset. */
	readonly dim3: DimensionReference | null;
	readonly invoiceNumber: string | null;
	readonly dueDate: string | null;
	/** `currencydate`: the line date, when the day book allows line dates. */
	readonly lineDate: string | null;
	readonly vatCode: string | null;
	readonly vatValue: string | null;
	readonly vatBaseValue: string | null;
	readonly vatRepValue: string | null;
	/** Company to post this line in, for intercompany transactions (`destoffice`). */
	readonly destinationCompany: string | null;
	readonly performance: Performance | null;
	/** Level of the matchable dimension, e.g. 2 for a customer. */
	readonly matchLevel: number | null;
	readonly relation: number | null;
	/** Amount still open in the transaction currency. */
	readonly openValue: string | null;
	readonly openBaseValue: string | null;
	readonly openRepValue: string | null;
	readonly matches: readonly MatchSet[];
}

/** A VAT line (`type="vat"`): the VAT amount of one VAT code. */
export interface VatLine extends LineBase {
	readonly vatCode: string;
	/** Amount the VAT was calculated on. */
	readonly vatTurnover: string | null;
	readonly vatBaseTurnover: string | null;
	readonly vatRepTurnover: string | null;
	/** ID of the line the VAT belongs to. */
	readonly baseline: number | null;
	readonly performance: Performance | null;
}

/**
 * The total line (`type="total"`) of a sales or purchase transaction: what the customer owes or what is owed to the
 * supplier, including VAT.
 */
export interface InvoiceTotalLine extends LineBase {
	/** `dim1`: the accounts receivable (e.g. `1300`) or payable (e.g. `1600`) account. */
	readonly dim1: DimensionReference;
	/** `dim2`: the customer or supplier. */
	readonly dim2: DimensionReference;
	readonly vatTotal: string | null;
	readonly vatBaseTotal: string | null;
	readonly vatRepTotal: string | null;
	readonly matchLevel: number | null;
	readonly relation: number | null;
	/** Date the invoice was matched; `null` while it is not (fully) matched. */
	readonly matchDate: string | null;
	readonly openValue: string | null;
	/** Signed: positive for a debit total line (sales invoice), negative for a credit one (purchase invoice). */
	readonly openBaseValue: string | null;
	readonly openRepValue: string | null;
	/** Payments matched with this invoice; empty when nothing is matched. */
	readonly matches: readonly MatchSet[];
}

/**
 * The total line (`type="total"`) of a bank or cash transaction: the bank or cash account, with the total of all
 * other lines including VAT. Debit when money came in on balance, credit when it went out.
 */
export interface TotalLine extends LineBase {
	/** `dim1`: the bank or cash account, e.g. `1010`. */
	readonly dim1: DimensionReference;
	readonly invoiceNumber: string | null;
	readonly vatTotal: string | null;
	readonly vatBaseTotal: string | null;
	readonly vatRepTotal: string | null;
}

/** The header values every transaction has, as Twinfield returns them. */
export interface TransactionBase {
	/** The company (office) with its organisation. */
	readonly company: CompanyReference;
	/** Day book (transaction type) code, e.g. `MEMO`. */
	readonly dayBook: string;
	/** Transaction number, e.g. `202600045`. */
	readonly number: number;
	readonly status: TransactionStatus;
	readonly period: Period;
	/** Currency code, e.g. `EUR`. */
	readonly currency: string;
	/** `yyyy-mm-dd`. */
	readonly date: string;
	/** Where the transaction comes from, e.g. `import` or `manual`. */
	readonly origin: string | null;
	/** ID (GUID) of the origin. */
	readonly originReference: string | null;
	/** Code of the user who created the transaction. */
	readonly user: string | null;
	/** `yyyy-mm-ddThh:mm:ss`, local time of Twinfield. */
	readonly inputDate: string | null;
	readonly modificationDate: string | null;
	readonly freeText1: string | null;
	readonly freeText2: string | null;
	readonly freeText3: string | null;
}

const WIRE_STATUSES = ['temporary', 'final'] as const;
const WIRE_MATCH_STATUSES = ['available', 'matched', 'proposed', 'notmatchable'] as const;
const DEBIT_CREDIT = ['debit', 'credit'] as const;
const PERFORMANCE_TYPES = ['services', 'goods'] as const;
const LINE_TYPES = ['total', 'detail', 'vat'] as const;

/** @internal */
export function statusFromWire(status: (typeof WIRE_STATUSES)[number]): TransactionStatus {
	return status === 'temporary' ? 'provisional' : 'final';
}

/** @internal */
export function statusToWire(status: TransactionStatus): (typeof WIRE_STATUSES)[number] {
	return status === 'provisional' ? 'temporary' : 'final';
}

/**
 * The child element when it is there and not empty. Twinfield leaves optional elements out of a transaction
 * response when they have no value, or sends them empty.
 *
 * @internal
 */
export function optionalChild(parent: XmlReader, name: string): XmlReader | null {
	const child = parent.nullableChild(name);

	return child === null || child.text() === '' ? null : child;
}

/** @internal */
export function optionalString(parent: XmlReader, name: string): string | null {
	return optionalChild(parent, name)?.text() ?? null;
}

/** @internal */
export function optionalAmount(parent: XmlReader, name: string): string | null {
	return optionalChild(parent, name) === null ? null : parent.amount(name);
}

/** @internal */
export function optionalInt(parent: XmlReader, name: string): number | null {
	return optionalChild(parent, name) === null ? null : parent.int(name);
}

/** @internal */
export function optionalDate(parent: XmlReader, name: string): string | null {
	return optionalChild(parent, name) === null ? null : parent.nullableDate(name);
}

/** @internal */
export function requiredDate(parent: XmlReader, name: string): string {
	const date = parent.nullableDate(name);

	if (date === null) {
		throw parent.child(name).invalid('a date yyyymmdd');
	}

	return date;
}

/** An exchange rate, e.g. `1.500000000`. @internal */
export function optionalRate(parent: XmlReader, name: string): string | null {
	const child = optionalChild(parent, name);

	if (child === null) {
		return null;
	}

	if (!/^\d+(?:\.\d+)?$/.test(child.text())) {
		throw child.invalid('an exchange rate');
	}

	return child.text();
}

function rate(parent: XmlReader, name: string): string {
	const value = optionalRate(parent, name);

	if (value === null) {
		throw parent.child(name).invalid('an exchange rate');
	}

	return value;
}

/** @internal */
export function optionalDimension(parent: XmlReader, name: string): DimensionReference | null {
	const child = optionalChild(parent, name);

	if (child === null) {
		return null;
	}

	const attribute = (attribute: string): string | null => {
		const value = child.hasAttribute(attribute) ? child.attribute(attribute) : '';

		return value === '' ? null : value;
	};

	return {
		code: child.text(),
		// The bank transaction documentation shows `type`; the sales documentation and live responses `dimensiontype`.
		type: attribute('type') ?? attribute('dimensiontype'),
		name: attribute('name'),
	};
}

/** @internal */
export function requiredDimension(parent: XmlReader, name: string): DimensionReference {
	const dimension = optionalDimension(parent, name);

	if (dimension === null) {
		throw new UnexpectedResponseError(`${parent.path}/${name} is missing or empty.`);
	}

	return dimension;
}

/** @internal */
export function performanceFromXml(line: XmlReader): Performance | null {
	if (optionalChild(line, 'performancetype') === null) {
		return null;
	}

	const type = line.enum('performancetype', PERFORMANCE_TYPES);
	const date = optionalDate(line, 'performancedate');

	if (type === 'goods' && date !== null) {
		throw new UnexpectedResponseError(`${line.path} has a performance date for goods: only services have one.`);
	}

	return {
		type,
		country: optionalString(line, 'performancecountry'),
		vatNumber: optionalString(line, 'performancevatnumber'),
		date,
	};
}

function matchStatus(line: XmlReader): MatchStatus {
	const status = line.enum('matchstatus', WIRE_MATCH_STATUSES);

	return status === 'notmatchable' ? 'notMatchable' : status;
}

function matchSetsFromXml(line: XmlReader): MatchSet[] {
	const matches = line.nullableChild('matches');

	return (matches?.list('set') ?? []).map((set) => ({
		status: set.hasAttribute('status') ? statusFromWire(set.enumAttribute('status', WIRE_STATUSES)) : null,
		matchDate: requiredDate(set, 'matchdate'),
		matchValue: set.amount('matchvalue'),
		lines: set
			.child('lines')
			.list('line')
			.map((matchLine) => {
				// Fixed value in the documentation.
				if (matchLine.string('method') !== 'payment') {
					throw matchLine.child('method').invalid('payment');
				}

				return {
					dayBook: matchLine.string('code'),
					number: matchLine.int('number'),
					line: matchLine.int('line'),
					matchValue: matchLine.amount('matchvalue'),
				};
			}),
	}));
}

function lineBase(line: XmlReader): LineBase {
	return {
		id: Number(line.attribute('id')),
		dim1: requiredDimension(line, 'dim1'),
		debitCredit: line.enum('debitcredit', DEBIT_CREDIT),
		value: line.amount('value'),
		baseValue: line.amount('basevalue'),
		rate: rate(line, 'rate'),
		repValue: optionalAmount(line, 'repvalue'),
		repRate: optionalRate(line, 'reprate'),
		description: optionalString(line, 'description'),
		matchStatus: matchStatus(line),
		freeChar: optionalString(line, 'freechar'),
		comment: optionalString(line, 'comment'),
	};
}

function detailLineFromXml(line: XmlReader): DetailLine {
	return {
		...lineBase(line),
		dim2: optionalDimension(line, 'dim2'),
		dim3: optionalDimension(line, 'dim3'),
		invoiceNumber: optionalString(line, 'invoicenumber'),
		dueDate: optionalDate(line, 'duedate'),
		lineDate: optionalDate(line, 'currencydate'),
		vatCode: optionalString(line, 'vatcode'),
		vatValue: optionalAmount(line, 'vatvalue'),
		vatBaseValue: optionalAmount(line, 'vatbasevalue'),
		vatRepValue: optionalAmount(line, 'vatrepvalue'),
		destinationCompany: optionalString(line, 'destoffice'),
		performance: performanceFromXml(line),
		matchLevel: optionalInt(line, 'matchlevel'),
		relation: optionalInt(line, 'relation'),
		// Responses use openvalue, openbasevalue and openrepvalue; the reference table names the last two
		// basevalueopen and repvalueopen.
		openValue: optionalAmount(line, 'openvalue') ?? optionalAmount(line, 'valueopen'),
		openBaseValue: optionalAmount(line, 'openbasevalue') ?? optionalAmount(line, 'basevalueopen'),
		openRepValue: optionalAmount(line, 'openrepvalue') ?? optionalAmount(line, 'repvalueopen'),
		matches: matchSetsFromXml(line),
	};
}

function vatLineFromXml(line: XmlReader): VatLine {
	return {
		...lineBase(line),
		vatCode: line.string('vatcode'),
		vatTurnover: optionalAmount(line, 'vatturnover'),
		vatBaseTurnover: optionalAmount(line, 'vatbaseturnover'),
		vatRepTurnover: optionalAmount(line, 'vatrepturnover'),
		baseline: optionalInt(line, 'baseline'),
		performance: performanceFromXml(line),
	};
}

function invoiceTotalLineFromXml(line: XmlReader): InvoiceTotalLine {
	return {
		...lineBase(line),
		dim2: requiredDimension(line, 'dim2'),
		vatTotal: optionalAmount(line, 'vattotal'),
		vatBaseTotal: optionalAmount(line, 'vatbasetotal'),
		vatRepTotal: optionalAmount(line, 'vatreptotal'),
		matchLevel: optionalInt(line, 'matchlevel'),
		relation: optionalInt(line, 'relation'),
		matchDate: optionalDate(line, 'matchdate'),
		// Live responses only have basevalueopen. The reference table names valueopen, basevalueopen and
		// repvalueopen, the response example openvalue, openbasevalue and openrepvalue: read both.
		openValue: optionalAmount(line, 'valueopen') ?? optionalAmount(line, 'openvalue'),
		openBaseValue: optionalAmount(line, 'basevalueopen') ?? optionalAmount(line, 'openbasevalue'),
		openRepValue: optionalAmount(line, 'repvalueopen') ?? optionalAmount(line, 'openrepvalue'),
		matches: matchSetsFromXml(line),
	};
}

/** The `<lines>` of a transaction response, by line type. @internal */
export interface TransactionLines {
	readonly total: XmlReader | null;
	readonly details: DetailLine[];
	readonly vat: VatLine[];
}

/** @internal */
export function transactionLinesFromXml(transaction: XmlReader): TransactionLines {
	const lines = transaction.child('lines');
	let total: XmlReader | null = null;
	const details: DetailLine[] = [];
	const vat: VatLine[] = [];

	for (const line of lines.list('line')) {
		if (!/^\d+$/.test(line.attribute('id'))) {
			throw new UnexpectedResponseError(`${line.path}/@id is "${line.attribute('id')}", expected an integer.`);
		}

		switch (line.enumAttribute('type', LINE_TYPES)) {
			case 'total':
				if (total !== null) {
					throw new UnexpectedResponseError(`${lines.path} has more than one total line.`);
				}

				total = line;
				break;
			case 'detail':
				details.push(detailLineFromXml(line));
				break;
			case 'vat':
				vat.push(vatLineFromXml(line));
				break;
		}
	}

	return { total, details, vat };
}

/** The total line of a sales or purchase transaction. @internal */
export function requireInvoiceTotal(transaction: XmlReader, lines: TransactionLines): InvoiceTotalLine {
	if (lines.total === null) {
		throw new UnexpectedResponseError(`${transaction.path}/lines has no total line.`);
	}

	return invoiceTotalLineFromXml(lines.total);
}

/** The total line of a bank or cash transaction. @internal */
export function requireTotal(transaction: XmlReader, lines: TransactionLines): TotalLine {
	if (lines.total === null) {
		throw new UnexpectedResponseError(`${transaction.path}/lines has no total line.`);
	}

	const total = lines.total;

	return {
		...lineBase(total),
		invoiceNumber: optionalString(total, 'invoicenumber'),
		vatTotal: optionalAmount(total, 'vattotal'),
		vatBaseTotal: optionalAmount(total, 'vatbasetotal'),
		vatRepTotal: optionalAmount(total, 'vatreptotal'),
	};
}

/** Checks that there is no total line, as for a journal transaction. @internal */
export function requireNoTotal(transaction: XmlReader, lines: TransactionLines): void {
	if (lines.total !== null) {
		throw new UnexpectedResponseError(`${transaction.path}/lines has a total line, expected none.`);
	}
}

/** The header values of a `<transaction>` of a read or save response. @internal */
export function transactionBaseFromXml(transaction: XmlReader, organisation: Organisation): TransactionBase {
	const header = transaction.child('header');
	const periodElement = header.child('period');
	let period: Period;

	try {
		period = parsePeriod(periodElement.text());
	} catch {
		throw periodElement.invalid('a period yyyy/pp');
	}

	const number = header.int('number');

	if (number < 1) {
		throw header.child('number').invalid('a transaction number of 1 or more');
	}

	return {
		company: { organisation, code: header.string('office') },
		dayBook: header.string('code'),
		number,
		status: statusFromWire(transaction.enumAttribute('location', WIRE_STATUSES)),
		period,
		currency: header.string('currency'),
		date: requiredDate(header, 'date'),
		origin: optionalString(header, 'origin'),
		originReference: optionalString(header, 'originreference'),
		user: optionalString(header, 'user'),
		inputDate: optionalChild(header, 'inputdate') === null ? null : header.dateTime('inputdate'),
		modificationDate: optionalChild(header, 'modificationdate') === null ? null : header.dateTime('modificationdate'),
		freeText1: optionalString(header, 'freetext1'),
		freeText2: optionalString(header, 'freetext2'),
		freeText3: optionalString(header, 'freetext3'),
	};
}

/** The amount with sign: positive for credit, negative for debit. @internal */
export function signedCents(debitCredit: DebitCreditSide, amount: string): bigint {
	const cents = amountToCents(amount);

	return debitCredit === 'credit' ? cents : -cents;
}

/** Sum of amounts as an amount string. @internal */
export function sumAmounts(amounts: readonly string[]): string {
	return centsToAmount(amounts.reduce((sum, amount) => sum + amountToCents(amount), 0n));
}
