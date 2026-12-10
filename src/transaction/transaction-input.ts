import { toXmlDate } from '../dates.js';
import { formatPeriod, type PeriodInput, toPeriod } from '../period/period.js';
import {
	element,
	elementWithAttributes,
	optionalElement,
	type XmlContent,
	type XmlFragment,
} from '../soap/envelope.js';
import { amountToCents, centsToAmount, checkCode, checkMaxLength, checkVatCode, toAmount } from '../values.js';
import {
	type DebitCreditSide,
	type DetailLine,
	type PerformanceType,
	statusToWire,
	type TransactionBase,
	type VatLine,
} from './transaction.js';

/** Performance details of a line with an ICT VAT code (intra-community supplies). */
export interface PerformanceInput {
	readonly type: PerformanceType;
	/** ISO country code of 2 capitals, e.g. `DE`. Without it, Twinfield takes the country of the customer. */
	readonly country?: string | null | undefined;
	/** At most 16 characters. Without it, Twinfield takes the VAT number of the customer. */
	readonly vatNumber?: string | null | undefined;
	/** `yyyy-mm-dd`; only for services, and mandatory for services with an ICT VAT code. */
	readonly date?: string | null | undefined;
}

/** A line of another transaction to match with, e.g. line 1 (the total line) of a sales invoice. */
export interface MatchLineInput {
	/** Day book (transaction type) code of that transaction, e.g. `VRK`. */
	readonly dayBook: string;
	/** Transaction number, e.g. `202600012`. */
	readonly number: number;
	/** Line ID within that transaction. */
	readonly line: number;
	/** Amount to match, e.g. `'435.55'`; not zero. */
	readonly matchValue: string;
}

/** A match set to send with a detail line: the lines of other transactions this line pays. */
export interface MatchSetInput {
	/** `yyyy-mm-dd`. */
	readonly matchDate: string;
	/** At least one. The match value of the set is the sum of its lines. */
	readonly lines: readonly MatchLineInput[];
}

/**
 * A detail line to create or update: what the money is for, without VAT.
 *
 * ```ts
 * { debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '121.00', invoiceNumber: '2026-0042' }
 * ```
 *
 * Amounts are positive and `debitCredit` gives the side. Twinfield returns negative amounts for some imported lines
 * (e.g. a discount line `debit -11.72`), so a negative amount is sent as it is.
 */
export interface DetailLineInput {
	/**
	 * The side. Required in a journal transaction; in a sales or purchase transaction the side of an invoice line is
	 * the default: credit for sales, debit for purchase, and the other side for a credit note.
	 */
	readonly debitCredit?: DebitCreditSide | undefined;
	/** Balance sheet or profit and loss account, e.g. `1300` or `8000`. */
	readonly dim1: string;
	/** Amount without VAT, e.g. `'100.00'`. */
	readonly value: string;
	/** Customer or supplier (with the accounts receivable or payable account as `dim1`), or cost center. */
	readonly dim2?: string | null | undefined;
	/** Project or asset. */
	readonly dim3?: string | null | undefined;
	/** At most 40 characters: for a customer or supplier, the invoice this line pays. */
	readonly invoiceNumber?: string | null | undefined;
	/** At most 40 characters. */
	readonly description?: string | null | undefined;
	/** At most 255 characters. */
	readonly comment?: string | null | undefined;
	/** VAT code, e.g. `VH`. */
	readonly vatCode?: string | null | undefined;
	/**
	 * The VAT amount. Twinfield checks it and refuses the transaction when it differs. Required with a VAT code when
	 * the transaction has no VAT lines, so the SDK can calculate the total.
	 */
	readonly vatValue?: string | null | undefined;
	/** Exchange rate from the transaction currency to the base currency, e.g. `'0.9215'`; else Twinfield's rate. */
	readonly rate?: string | null | undefined;
	/** Amount in the base currency, when you know it exactly. */
	readonly baseValue?: string | null | undefined;
	/** Exchange rate from the transaction currency to the reporting currency. */
	readonly repRate?: string | null | undefined;
	/** `yyyy-mm-dd`. */
	readonly dueDate?: string | null | undefined;
	/** `currencydate`, `yyyy-mm-dd`: only when the day book allows or requires line dates. */
	readonly lineDate?: string | null | undefined;
	/** Company to post this line in, for intercompany transactions (`destoffice`). */
	readonly destinationCompany?: string | null | undefined;
	/** Mandatory for an ICT VAT code. */
	readonly performance?: PerformanceInput | null | undefined;
	/** One character. */
	readonly freeChar?: string | null | undefined;
	/** Lines of other transactions this line pays. Without them, Twinfield can still match by invoice number. */
	readonly matches?: readonly MatchSetInput[] | undefined;
}

/**
 * A VAT line to create or update. VAT lines are optional: a VAT code with amount on a detail line is usually enough.
 * When you add VAT lines, Twinfield checks them against its own calculation and refuses the transaction when they
 * differ (up to two cents with `autoBalanceVat`).
 */
export interface VatLineInput {
	readonly debitCredit: DebitCreditSide;
	readonly vatCode: string;
	/** The VAT amount; not negative. */
	readonly value: string;
	/** The VAT balance account. Without it, Twinfield takes the account of the VAT code. */
	readonly dim1?: string | null | undefined;
	/** Amount the VAT was calculated on. */
	readonly turnover?: string | null | undefined;
	/**
	 * ID of the line this VAT belongs to. Lines get IDs in order: the total line (sales and purchase) is 1, then the
	 * detail lines, then the VAT lines.
	 */
	readonly baseline?: number | null | undefined;
	/** At most 40 characters. */
	readonly description?: string | null | undefined;
	/** At most 255 characters. */
	readonly comment?: string | null | undefined;
	readonly performance?: PerformanceInput | null | undefined;
	/** One character. */
	readonly freeChar?: string | null | undefined;
}

/** What every transaction to create or update has. */
export interface TransactionInputBase {
	/** Day book (transaction type) code, e.g. `MEMO`. */
	readonly dayBook: string;
	/** Transaction date, `yyyy-mm-dd`; Twinfield derives the period from it. */
	readonly date: string;
	/** Number of an existing transaction, to update it with `save()`. Leave it out for a new transaction. */
	readonly number?: number | null | undefined;
	/** Currency code, e.g. `EUR`; without it, the currency of the day book. */
	readonly currency?: string | null | undefined;
	/** Financial period, e.g. `'2026/11'`; without it, Twinfield derives it from the date. */
	readonly period?: PeriodInput | null | undefined;
	/** Free text fields, as defined on the day book. */
	readonly freeText1?: string | null | undefined;
	readonly freeText2?: string | null | undefined;
	readonly freeText3?: string | null | undefined;
	/** When there are VAT lines, the total uses their amounts instead of the VAT amounts of the detail lines. */
	readonly vatLines?: readonly VatLineInput[] | undefined;
	/** Save as final: it cannot be changed or deleted afterwards. The default is provisional. */
	readonly final?: boolean | undefined;
	/** Let Twinfield round VAT differences of at most two cents (`autobalancevat`). */
	readonly autoBalanceVat?: boolean | undefined;
	/** Whether Twinfield returns warnings (`raisewarning`, default true). */
	readonly raiseWarnings?: boolean | undefined;
	/** No warning when the date is outside the period, e.g. for a transaction in a closed month. */
	readonly ignoreDateWarning?: boolean | undefined;
}

/** How a kind of transaction writes its own parts. @internal */
export interface TransactionKind<TInput> {
	/** E.g. `Journal transaction`, for messages. */
	readonly name: string;
	/** The side of a detail line without `debitCredit`, or `undefined` when it is required. */
	defaultSide(input: TInput): DebitCreditSide | undefined;
	/** Checks the input before the XML is built, with the signed sum of the lines (credit positive). */
	validate(input: TInput, linesTotal: bigint, lineCount: number): void;
	/** Header elements after the date and before the free text fields, with the signed sum of the lines. */
	header(input: TInput, linesTotal: bigint): XmlContent[];
	/** The total line with ID 1, or `undefined` when the kind has none. */
	totalLine(input: TInput, linesTotal: bigint): XmlFragment | undefined;
}

/** `undefined` for `null`, `undefined` and `''`. */
function present(value: string | null | undefined): string | undefined {
	return value === null || value === undefined || value === '' ? undefined : value;
}

/** An optional text of at most `max` characters; empty is left out. @internal */
export function optionalText(what: string, value: string | null | undefined, max: number): string | undefined {
	const text = present(value);

	return text === undefined ? undefined : checkMaxLength(what, text, max);
}

/** A dimension code on a line: 1–16 characters. @internal */
export function checkDimension(what: string, code: string): string {
	if (code === '') {
		throw new TypeError(`${what} must not be empty.`);
	}

	return checkMaxLength(what, code, 16);
}

function optionalDimension(what: string, code: string | null | undefined): string | undefined {
	const value = present(code);

	return value === undefined ? undefined : checkDimension(what, value);
}

/** One character, or `undefined`. @internal */
export function optionalFreeChar(value: string | null | undefined): string | undefined {
	const freeChar = present(value);

	// A surrogate pair is one character, as in checkMaxLength().
	if (freeChar !== undefined && freeChar.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '_').length !== 1) {
		throw new TypeError(`Free character must be one character, "${freeChar}" given.`);
	}

	return freeChar;
}

/** `yyyymmdd`, or `undefined`. @internal */
export function optionalXmlDate(what: string, value: string | null | undefined): string | undefined {
	const date = present(value);

	return date === undefined ? undefined : toXmlDate(date, what);
}

function optionalRate(what: string, value: string | null | undefined): string | undefined {
	const rate = present(value);

	if (rate !== undefined && (!/^\d+(?:\.\d+)?$/.test(rate) || !/[1-9]/.test(rate))) {
		throw new TypeError(`${what} "${rate}" is not an exchange rate: use a positive number as string.`);
	}

	return rate;
}

function optionalAmount(value: string | null | undefined): string | undefined {
	const amount = present(value);

	return amount === undefined ? undefined : toAmount(amount);
}

function absolute(amount: string): string {
	return amount.startsWith('-') ? amount.slice(1) : amount;
}

function performanceXml(performance: PerformanceInput | null | undefined): XmlContent[] {
	if (performance === null || performance === undefined) {
		return [];
	}

	const country = present(performance.country);
	const vatNumber = optionalText('Performance VAT number', performance.vatNumber, 16);
	const date = optionalXmlDate('Performance date', performance.date);

	if (country !== undefined && !/^[A-Z]{2}$/.test(country)) {
		throw new TypeError(`"${country}" is not a country code of 2 capitals, e.g. "DE".`);
	}

	if (performance.type === 'goods' && date !== undefined) {
		throw new TypeError('A performance date is only allowed for services.');
	}

	return [
		element('performancetype', performance.type),
		optionalElement('performancecountry', country),
		optionalElement('performancevatnumber', vatNumber),
		optionalElement('performancedate', date),
	];
}

function matchSetXml(set: MatchSetInput): XmlFragment {
	if (set.lines.length === 0) {
		throw new TypeError('A match set needs at least one line.');
	}

	let total = 0n;
	const lines = set.lines.map((line) => {
		if (!Number.isInteger(line.number) || line.number < 1) {
			throw new RangeError(`Match line transaction number must be positive, ${line.number} given.`);
		}

		if (!Number.isInteger(line.line) || line.line < 1) {
			throw new RangeError(`Match line ID must be positive, ${line.line} given.`);
		}

		const matchValue = toAmount(line.matchValue);

		if (amountToCents(matchValue) === 0n) {
			throw new RangeError('Match value must not be zero.');
		}

		total += amountToCents(matchValue);

		return element(
			'line',
			element('code', checkCode(line.dayBook)),
			element('number', line.number),
			element('line', line.line),
			// Fixed value in the documentation.
			element('method', 'payment'),
			element('matchvalue', matchValue),
		);
	});

	return element(
		'set',
		element('matchdate', toXmlDate(set.matchDate, 'Match date')),
		element('lines', lines),
		element('matchvalue', centsToAmount(total)),
	);
}

/** A detail line, checked, with its side and amounts for the total. */
interface ResolvedLine {
	readonly side: DebitCreditSide;
	readonly value: string;
	readonly vatCode: string | undefined;
	readonly vatValue: string | undefined;
	xml(id: number): XmlFragment;
}

function resolveDetailLine(
	line: DetailLineInput,
	index: number,
	defaultSide: DebitCreditSide | undefined,
): ResolvedLine {
	const side = line.debitCredit ?? defaultSide;

	if (side === undefined) {
		throw new TypeError(`Line ${index + 1} needs debitCredit: 'debit' or 'credit'.`);
	}

	const value = toAmount(line.value);
	const vatCode = present(line.vatCode);
	const vatValue = optionalAmount(line.vatValue);
	const baseValue = optionalAmount(line.baseValue);

	if (vatCode === undefined && vatValue !== undefined) {
		throw new TypeError(`Line ${index + 1} has a VAT amount without VAT code.`);
	}

	const content: XmlContent[] = [
		element('dim1', checkDimension('Line dim1', line.dim1)),
		optionalElement('dim2', optionalDimension('Line dim2', line.dim2)),
		optionalElement('dim3', optionalDimension('Line dim3', line.dim3)),
		element('debitcredit', side),
		element('value', value),
		optionalElement('rate', optionalRate('Rate', line.rate)),
		optionalElement('basevalue', baseValue === undefined ? undefined : absolute(baseValue)),
		optionalElement('reprate', optionalRate('Reporting rate', line.repRate)),
		optionalElement('duedate', optionalXmlDate('Line due date', line.dueDate)),
		optionalElement('currencydate', optionalXmlDate('Line date', line.lineDate)),
		optionalElement('invoicenumber', optionalText('Line invoice number', line.invoiceNumber, 40)),
		optionalElement('description', optionalText('Line description', line.description, 40)),
		optionalElement('vatcode', vatCode === undefined ? undefined : checkVatCode(vatCode)),
		optionalElement('vatvalue', vatValue),
		optionalElement('destoffice', present(line.destinationCompany)),
		...performanceXml(line.performance),
		optionalElement('freechar', optionalFreeChar(line.freeChar)),
		optionalElement('comment', optionalText('Line comment', line.comment, 255)),
		line.matches !== undefined && line.matches.length > 0
			? element('matches', line.matches.map(matchSetXml))
			: undefined,
	];

	return {
		side,
		value,
		vatCode,
		vatValue,
		xml: (id) => elementWithAttributes('line', { type: 'detail', id: String(id) }, ...content),
	};
}

function resolveVatLine(line: VatLineInput): { cents: bigint; xml(id: number): XmlFragment } {
	const value = toAmount(line.value);

	if (value.startsWith('-')) {
		throw new RangeError(
			`VAT amount must not be negative, ${value} given: use the other side (debit or credit) instead.`,
		);
	}

	if (line.vatCode === '') {
		throw new TypeError('A VAT line needs a VAT code.');
	}

	const baseline = line.baseline ?? undefined;

	if (baseline !== undefined && (!Number.isInteger(baseline) || baseline < 1)) {
		throw new RangeError(`Baseline must be a line ID of 1 or more, ${baseline} given.`);
	}

	const content: XmlContent[] = [
		optionalElement('dim1', optionalDimension('VAT line dim1', line.dim1)),
		element('debitcredit', line.debitCredit),
		element('value', value),
		optionalElement('vatturnover', optionalAmount(line.turnover)),
		element('vatcode', checkVatCode(line.vatCode)),
		optionalElement('baseline', baseline),
		optionalElement('description', optionalText('VAT line description', line.description, 40)),
		...performanceXml(line.performance),
		optionalElement('freechar', optionalFreeChar(line.freeChar)),
		optionalElement('comment', optionalText('VAT line comment', line.comment, 255)),
	];

	return {
		cents: line.debitCredit === 'credit' ? amountToCents(value) : -amountToCents(value),
		xml: (id) => elementWithAttributes('line', { type: 'vat', id: String(id) }, ...content),
	};
}

/**
 * The `<transaction>` element of a request. Checks the input first.
 *
 * @throws TypeError|RangeError For an invalid input, before anything is sent.
 * @internal
 */
export function transactionXml<TInput extends TransactionInputBase & { readonly lines: readonly DetailLineInput[] }>(
	input: TInput,
	company: string,
	kind: TransactionKind<TInput>,
): XmlFragment {
	const dayBook = checkCode(input.dayBook);
	const number = input.number ?? undefined;

	if (number !== undefined && (!Number.isInteger(number) || number < 1)) {
		throw new RangeError(`Transaction number must be 1 or more, ${number} given.`);
	}

	if (input.lines.length === 0) {
		throw new TypeError(`${kind.name} in day book ${dayBook} has no lines.`);
	}

	const vatLines = (input.vatLines ?? []).map(resolveVatLine);
	const lines = input.lines.map((line, index) => resolveDetailLine(line, index, kind.defaultSide(input)));

	lines.forEach((line, index) => {
		if (vatLines.length === 0 && line.vatCode !== undefined && line.vatValue === undefined) {
			throw new TypeError(
				`Line ${index + 1} has VAT code ${line.vatCode} without VAT amount: give vatValue, so the transaction balances.`,
			);
		}
	});

	// Credit positive, debit negative; including the VAT of the detail lines when there are no VAT lines.
	let linesTotal = vatLines.reduce((sum, line) => sum + line.cents, 0n);

	for (const line of lines) {
		const cents = amountToCents(line.value) + (vatLines.length === 0 ? amountToCents(line.vatValue ?? '0') : 0n);

		linesTotal += line.side === 'credit' ? cents : -cents;
	}

	kind.validate(input, linesTotal, lines.length + vatLines.length);

	const currency = present(input.currency);
	const period = input.period === null || input.period === undefined ? undefined : formatPeriod(toPeriod(input.period));
	const header = element(
		'header',
		element('office', company),
		element('code', dayBook),
		optionalElement('number', number),
		optionalElement('period', period),
		optionalElement('currency', currency === undefined ? undefined : checkCode(currency)),
		elementWithAttributes(
			'date',
			{ raisewarning: input.ignoreDateWarning === true ? 'false' : undefined },
			toXmlDate(input.date, 'Transaction date'),
		),
		...kind.header(input, linesTotal),
		optionalElement('freetext1', present(input.freeText1)),
		optionalElement('freetext2', present(input.freeText2)),
		optionalElement('freetext3', present(input.freeText3)),
	);
	const total = kind.totalLine(input, linesTotal);
	let id = total === undefined ? 1 : 2;

	return elementWithAttributes(
		'transaction',
		{
			destiny: statusToWire(input.final === true ? 'final' : 'provisional'),
			autobalancevat: input.autoBalanceVat === true ? 'true' : undefined,
			raisewarning: input.raiseWarnings === undefined ? undefined : String(input.raiseWarnings),
		},
		header,
		element('lines', total, ...lines.map((line) => line.xml(id++)), ...vatLines.map((line) => line.xml(id++))),
	);
}

/**
 * The input of a detail line of a response, to send it again. Base and reporting amounts are left out: Twinfield
 * calculates them again from the rates. Match sets are left out too: they are already matched.
 *
 * @internal
 */
export function detailLineToInput(line: DetailLine): DetailLineInput {
	return {
		debitCredit: line.debitCredit,
		dim1: line.dim1.code,
		value: line.value,
		dim2: line.dim2?.code ?? null,
		dim3: line.dim3?.code ?? null,
		invoiceNumber: line.invoiceNumber,
		description: line.description,
		comment: line.comment,
		vatCode: line.vatCode,
		vatValue: line.vatCode === null ? null : line.vatValue,
		rate: line.rate,
		repRate: line.repRate,
		dueDate: line.dueDate,
		lineDate: line.lineDate,
		destinationCompany: line.destinationCompany,
		performance: line.performance,
		freeChar: line.freeChar,
	};
}

/** @internal */
export function vatLineToInput(line: VatLine): VatLineInput {
	return {
		debitCredit: line.debitCredit,
		vatCode: line.vatCode,
		value: line.value,
		dim1: line.dim1.code,
		turnover: line.vatTurnover,
		baseline: line.baseline,
		description: line.description,
		comment: line.comment,
		performance: line.performance,
		freeChar: line.freeChar,
	};
}

/** The header values of a transaction as input, to send it again. @internal */
export function transactionBaseToInput(transaction: TransactionBase, vat: readonly VatLine[]): TransactionInputBase {
	return {
		dayBook: transaction.dayBook,
		date: transaction.date,
		number: transaction.number,
		currency: transaction.currency,
		period: transaction.period,
		freeText1: transaction.freeText1,
		freeText2: transaction.freeText2,
		freeText3: transaction.freeText3,
		vatLines: vat.map(vatLineToInput),
	};
}

/**
 * The input with the changes: a value that is `undefined` (or left out) keeps the current value. `lines` and
 * `vatLines` replace all lines.
 *
 * @internal
 */
export function mergeInput<TInput extends object>(current: TInput, changes: Partial<TInput>): TInput {
	const defined = Object.entries(changes).filter(([, value]) => value !== undefined);

	return { ...current, ...Object.fromEntries(defined) };
}

/** @throws TypeError When a new transaction has a number. @internal */
export function checkNew(input: { readonly dayBook: string; readonly number?: number | null | undefined }): void {
	if (input.number !== undefined && input.number !== null) {
		throw new TypeError(
			`A new transaction has no number, ${input.number} given: use update() to change transaction ` +
				`${input.dayBook} ${input.number}.`,
		);
	}
}
