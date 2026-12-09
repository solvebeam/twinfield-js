import { toXmlDate } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import type { DimensionReference } from '../office/office.js';
import type { CompanyReference } from '../organisation.js';
import type { ProcessXmlMessage } from '../process-xml/process-xml.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, optionalElement, type XmlFragment } from '../soap/envelope.js';
import { amountToCents, centsToAmount, checkCode, toAmount } from '../values.js';
import type { BankStatementDebitCredit } from './bank-statement.js';

/**
 * An electronic bank statement to import. Twinfield finds the bank book by its IBAN, account number or code: give
 * exactly one of `iban`, `account` and `bankBook`. Everything else is optional; Twinfield fills in the defaults.
 *
 * ```ts
 * const input: ElectronicBankStatementInput = {
 *   iban: 'NL91ABNA0417164300',
 *   date: '2026-11-09',
 *   number: 2,
 *   startValue: '7.68',
 *   closeValue: '151.18',
 *   lines: [
 *     { debitCredit: 'credit', value: '151.00', description: 'Invoice 2026-0042', contraIban: 'NL20INGB0001234567' },
 *     { debitCredit: 'debit', value: '7.50', description: 'Bank costs', type: 'N999' },
 *   ],
 * };
 * ```
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/electronic-bank-statements/#statement
 */
export interface ElectronicBankStatementInput {
	/** The IBAN of the bank book, e.g. `NL91ABNA0417164300`. */
	readonly iban?: string | undefined;
	/** The account number (BBAN) of the bank book. */
	readonly account?: string | undefined;
	/** The code of the bank book, e.g. `BNK`. */
	readonly bankBook?: string | undefined;
	/** `yyyy-mm-dd`. Without one, Twinfield uses the current date. */
	readonly date?: string | undefined;
	/** E.g. `EUR`. Without one, Twinfield uses the currency of the bank book. */
	readonly currency?: string | undefined;
	/** The statement number (not a transaction number). Without one, Twinfield takes the last number plus one. */
	readonly number?: number | undefined;
	/**
	 * The opening balance, e.g. `'7.68'`; may be negative. Without one, Twinfield takes the closing balance of the
	 * previous statement. With both balances, the lines must add up.
	 */
	readonly startValue?: string | undefined;
	/** The closing balance. Without one, Twinfield adds the lines to the opening balance. */
	readonly closeValue?: string | undefined;
	/** The sorting code; required when the bank of the bank book has a clearing code. */
	readonly sortCode?: string | undefined;
	/** At least one. */
	readonly lines: readonly ElectronicBankStatementLineInput[];
}

/**
 * A line to import: one payment as the bank reports it.
 *
 * @see https://developers.twinfield.com/documentation/api/transaction-data/electronic-bank-statements/#transaction
 */
export interface ElectronicBankStatementLineInput {
	/** `credit`: money received by the bank; `debit`: money paid by the bank. */
	readonly debitCredit: BankStatementDebitCredit;
	/** More than zero, e.g. `'151.00'`; `debitCredit` gives the direction. */
	readonly value: string;
	/** At most 500 characters. */
	readonly description?: string | undefined;
	/** The transaction type code of the bank, at most 4 characters, e.g. `N100`. */
	readonly type?: string | undefined;
	/** For own use, at most 40 characters. */
	readonly reference?: string | undefined;
	/** The IBAN of the other party; not together with `contraAccount`. */
	readonly contraIban?: string | undefined;
	/** The account number (BBAN) of the other party; not together with `contraIban`. */
	readonly contraAccount?: string | undefined;
	/** The name of the holder of `contraAccount`. */
	readonly contraName?: string | undefined;
	/** The payment reference (purpose of reverse payment). */
	readonly endToEndId?: string | undefined;
	/** The drop-out code. */
	readonly returnReason?: string | undefined;
}

/**
 * An electronic bank statement as Twinfield returns it after importing: with what Twinfield filled in and the
 * dimensions it allocated each line to.
 */
export interface ElectronicBankStatement {
	/** The company (office) with its organisation. */
	readonly company: CompanyReference;
	/** The code of the bank book, e.g. `BNK`. */
	readonly bankBook: string;
	readonly bankBookName: string | null;
	/** Twinfield returns what the input had, so either the account number or the IBAN may be `null`. */
	readonly account: string | null;
	readonly iban: string | null;
	/** `yyyy-mm-dd`. */
	readonly date: string;
	readonly currency: string;
	readonly number: number;
	readonly startValue: string;
	readonly closeValue: string;
	readonly lines: readonly ElectronicBankStatementLine[];
}

/** A line of an imported statement, with the dimensions Twinfield allocated it to. */
export interface ElectronicBankStatementLine {
	readonly debitCredit: BankStatementDebitCredit;
	/** More than zero. */
	readonly value: string;
	readonly description: string | null;
	/** The transaction type code of the bank, e.g. `N100`. */
	readonly type: string | null;
	readonly reference: string | null;
	readonly contraIban: string | null;
	readonly contraAccount: string | null;
	readonly endToEndId: string | null;
	readonly returnReason: string | null;
	/** By position 1 to 4, e.g. dim1 `1300` (debtors) and dim2 `1000` (the customer), or the suspense account. */
	readonly dimensions: Readonly<Partial<Record<1 | 2 | 3 | 4, DimensionReference>>>;
}

/** The result of one statement of `createMany()`, in the order of the inputs. */
export type ElectronicBankStatementImport =
	| {
			readonly status: 'created';
			/** The position in the inputs, from 0. */
			readonly index: number;
			readonly input: ElectronicBankStatementInput;
			readonly statement: ElectronicBankStatement;
			readonly warnings: readonly ProcessXmlMessage[];
	  }
	| {
			readonly status: 'failed';
			readonly index: number;
			readonly input: ElectronicBankStatementInput;
			/** At least one; `path` says where, e.g. `statements/statement[2]/iban`. */
			readonly errors: readonly ProcessXmlMessage[];
			readonly warnings: readonly ProcessXmlMessage[];
	  };

/**
 * `<statement target="electronicstatements">` for the input, in the element order of the documentation.
 *
 * @throws TypeError For an invalid input.
 */
export function electronicBankStatementXml(input: ElectronicBankStatementInput, company: string): XmlFragment {
	const identifiers = [input.iban, input.account, input.bankBook].filter((value) => value !== undefined);

	if (identifiers.length !== 1) {
		throw new TypeError('Give exactly one of iban, account and bankBook of a bank statement.');
	}

	for (const [field, value] of [
		['IBAN', input.iban],
		['account number', input.account],
		['sort code', input.sortCode],
	] as const) {
		if (value?.trim() === '') {
			throw new TypeError(`Bank statement ${field} must not be empty.`);
		}
	}

	if (input.number !== undefined && (!Number.isSafeInteger(input.number) || input.number < 1)) {
		throw new TypeError(`Bank statement number must be 1 or more, got ${input.number}.`);
	}

	if (input.lines.length === 0) {
		throw new TypeError('A bank statement needs at least one line.');
	}

	const lines = input.lines.map(lineXml);
	const startValue = input.startValue === undefined ? undefined : toAmount(input.startValue);
	const closeValue = input.closeValue === undefined ? undefined : toAmount(input.closeValue);

	if (startValue !== undefined && closeValue !== undefined) {
		const total = input.lines.reduce(
			(sum, line) => sum + (line.debitCredit === 'credit' ? 1n : -1n) * amountToCents(line.value),
			0n,
		);
		const expected = amountToCents(startValue) + total;

		if (expected !== amountToCents(closeValue)) {
			throw new TypeError(
				`The lines do not add up: opening balance ${startValue} plus ${centsToAmount(total)} is ` +
					`${centsToAmount(expected)}, but the closing balance is ${closeValue}.`,
			);
		}
	}

	return elementWithAttributes(
		'statement',
		{ target: 'electronicstatements' },
		optionalElement('account', input.account),
		optionalElement('iban', input.iban),
		optionalElement('date', input.date === undefined ? undefined : toXmlDate(input.date, 'Bank statement date')),
		optionalElement('currency', input.currency === undefined ? undefined : checkCode(input.currency)),
		optionalElement('statementnumber', input.number),
		optionalElement('code', input.bankBook === undefined ? undefined : checkCode(input.bankBook)),
		element('office', company),
		optionalElement('startvalue', startValue),
		optionalElement('closevalue', closeValue),
		optionalElement('sortcode', input.sortCode),
		element('transactions', lines),
	);
}

function lineXml(line: ElectronicBankStatementLineInput): XmlFragment {
	const value = toAmount(line.value);

	if (value.startsWith('-') || amountToCents(value) === 0n) {
		throw new TypeError(
			`Bank statement line value must be more than zero, got ${value}; debitCredit gives the direction.`,
		);
	}

	for (const [field, text, maximum] of [
		['description', line.description, 500],
		['type', line.type, 4],
		['reference', line.reference, 40],
	] as const) {
		if (text !== undefined && text.length > maximum) {
			throw new TypeError(`Bank statement line ${field} must be at most ${maximum} characters.`);
		}
	}

	if (filled(line.contraIban) && filled(line.contraAccount)) {
		throw new TypeError('Use either a contra IBAN or a contra account number, not both.');
	}

	if (filled(line.contraName) && !filled(line.contraAccount)) {
		throw new TypeError('A contra name needs a contra account number: Twinfield only has the name on <contraaccount>.');
	}

	return element(
		'transaction',
		filled(line.contraAccount)
			? elementWithAttributes(
					'contraaccount',
					{ name: filled(line.contraName) ? line.contraName : undefined },
					line.contraAccount,
				)
			: undefined,
		textElement('contraiban', line.contraIban),
		textElement('type', line.type),
		textElement('reference', line.reference),
		element('debitcredit', line.debitCredit),
		element('value', value),
		textElement('description', line.description),
		textElement('endtoendid', line.endToEndId),
		textElement('returnreason', line.returnReason),
	);
}

/** From a `<statement result="1">` of the response. */
export function electronicBankStatementFromXml(
	statement: XmlReader,
	client: CompanyReference,
): ElectronicBankStatement {
	const office = statement.string('office');
	const code = statement.child('code');
	const bankBookName = code.hasAttribute('name') ? code.attribute('name') : '';
	const transactions = statement.child('transactions');
	const lines = transactions.list('transaction').map(lineFromXml);

	if (transactions.hasAttribute('count') && transactions.intAttribute('count') !== lines.length) {
		throw new UnexpectedResponseError(
			`${transactions.path}/@count is ${transactions.intAttribute('count')}, but it has ${lines.length} lines.`,
		);
	}

	const date = statement.nullableDate('date');

	if (date === null) {
		throw statement.child('date').invalid('a date yyyymmdd');
	}

	return {
		company: office === client.code ? client : { organisation: client.organisation, code: office },
		bankBook: statement.string('code'),
		bankBookName: bankBookName === '' ? null : bankBookName,
		account: optionalText(statement, 'account'),
		iban: optionalText(statement, 'iban'),
		date,
		currency: statement.string('currency'),
		number: statement.int('statementnumber'),
		startValue: statement.amount('startvalue'),
		closeValue: statement.amount('closevalue'),
		lines,
	};
}

function lineFromXml(line: XmlReader): ElectronicBankStatementLine {
	const dimensions: Partial<Record<1 | 2 | 3 | 4, DimensionReference>> = {};

	for (const position of [1, 2, 3, 4] as const) {
		const dimension = line.nullableChild(`dim${position}`);

		if (dimension !== null && dimension.text() !== '') {
			const attribute = (name: string): string | null =>
				dimension.hasAttribute(name) && dimension.attribute(name) !== '' ? dimension.attribute(name) : null;

			dimensions[position] = {
				code: dimension.text(),
				// The bank transaction documentation shows `type`; live responses have `dimensiontype`.
				type: attribute('type') ?? attribute('dimensiontype'),
				name: attribute('name'),
			};
		}
	}

	return {
		debitCredit: line.enum('debitcredit', ['debit', 'credit'] as const),
		value: line.amount('value'),
		description: optionalText(line, 'description'),
		type: optionalText(line, 'type'),
		reference: optionalText(line, 'reference'),
		contraIban: optionalText(line, 'contraiban'),
		contraAccount: optionalText(line, 'contraaccount'),
		endToEndId: optionalText(line, 'endtoendid'),
		returnReason: optionalText(line, 'returnreason'),
		dimensions,
	};
}

/** An element for a filled value; left out for `undefined` and `''`. */
function textElement(name: string, value: string | undefined): XmlFragment | undefined {
	return filled(value) ? element(name, value) : undefined;
}

/** The text of an optional child; `null` when it is missing or empty. */
function optionalText(parent: XmlReader, name: string): string | null {
	const text = parent.nullableChild(name)?.text() ?? '';

	return text === '' ? null : text;
}

function filled(value: string | undefined): value is string {
	return value !== undefined && value !== '';
}
