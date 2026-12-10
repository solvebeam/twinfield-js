import type { ResultReader } from '../command-query/result-reader.js';
import { isValidDateTime, toXmlDate } from '../dates.js';
import type { StandardDimensionType } from '../dimension-type/dimension-type.js';
import { TwinfieldError } from '../errors.js';
import type { CompanyReference } from '../organisation.js';
import type { JsonReader } from '../rest/json-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import { amountToCents, checkCode, toAmount } from '../values.js';

/**
 * The kind of lines a match set matches (`matchcode`): lines on suspense accounts (070), of a customer (170), of a
 * supplier (270) or of a project (370).
 *
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/matching/
 */
export const MatchCode = {
	SuspenseAccounts: '070',
	Customers: '170',
	Suppliers: '270',
	Projects: '370',
} as const;

export type MatchCode = (typeof MatchCode)[keyof typeof MatchCode];

const DIMENSION_TYPES: Readonly<Record<MatchCode, StandardDimensionType>> = {
	'070': 'BAS',
	'170': 'DEB',
	'270': 'CRD',
	'370': 'PRJ',
};

/** The dimension type of the lines of a match code, e.g. `DEB` for `170`: what `matching.undo()` needs. */
export function matchCodeDimensionType(code: MatchCode): StandardDimensionType {
	return DIMENSION_TYPES[code];
}

/**
 * What Twinfield does with the match difference of a line (`writeoff/@type`): book it as an exchange rate difference
 * (`currency`), write it off (`writeoff`), or give it as a payment discount (`discount`).
 */
export type WriteOffType = 'currency' | 'writeoff' | 'discount';

/**
 * The difference of a matched line that is written off, given as a discount, or booked as an exchange rate
 * difference. Use a negative amount on a credit line, as Twinfield asks.
 */
export interface WriteOff {
	readonly type: WriteOffType;
	/** E.g. `'2.00'`; not zero. */
	readonly amount: string;
}

/**
 * A transaction line in a match set. Without match value and write-off, Twinfield matches the whole open amount of
 * the line. A `TransactionLineReference` from browse data fits as it is.
 */
export interface MatchInputLine {
	/** When given, e.g. by a `TransactionLineReference`: must be the company of the client. */
	readonly company?: CompanyReference | undefined;
	/** Day book (transaction type) code, e.g. `VRK`. */
	readonly dayBook: string;
	/** Transaction number, e.g. `202600070`. */
	readonly number: number;
	/** Line number, e.g. 1 for the total line of an invoice. */
	readonly line: number;
	/** Only for a partial payment, e.g. `'119.00'`; negative on a credit line; not zero. */
	readonly matchValue?: string | undefined;
	/** Only for an exchange rate difference, a write-off or a discount. */
	readonly writeOff?: WriteOff | undefined;
}

/**
 * A match set of existing transaction lines, e.g. a sales invoice and its payment. Send it with `matching.match()`.
 *
 * ```ts
 * {
 *   matchCode: MatchCode.Customers,
 *   matchDate: '2026-11-10',
 *   lines: [
 *     { dayBook: 'KAS', number: 202600014, line: 2 },
 *     { dayBook: 'VRK', number: 202600070, line: 1, matchValue: '119.00' },
 *   ],
 * }
 * ```
 *
 * To match a line while creating a bank or cash transaction, use `matches` on the detail line instead.
 */
export interface MatchInput {
	readonly matchCode: MatchCode;
	/** `yyyy-mm-dd`. */
	readonly matchDate: string;
	/** At least two. */
	readonly lines: readonly MatchInputLine[];
}

export type UndoMatchMessageType = 'Error' | 'Warning' | 'Informational';

/**
 * Message codes of UndoMatch: the dimension can not be found (`DimensionNotFoundByType`, `DimensionNotFoundByLevel`)
 * or is deleted (`DimensionDeleted`), there is no match set with this number (`MatchNotFound`), or its transactions
 * could not be deleted (`MatchingTransactionsCouldNotBeDeleted`).
 *
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/undo-match/
 */
export type UndoMatchMessageCode =
	| 'DimensionNotFoundByType'
	| 'DimensionDeleted'
	| 'DimensionNotFoundByLevel'
	| 'MatchNotFound'
	| 'MatchingTransactionsCouldNotBeDeleted';

const MESSAGE_TYPES: readonly UndoMatchMessageType[] = ['Error', 'Warning', 'Informational'];

const MESSAGE_CODES: readonly UndoMatchMessageCode[] = [
	'DimensionNotFoundByType',
	'DimensionDeleted',
	'DimensionNotFoundByLevel',
	'MatchNotFound',
	'MatchingTransactionsCouldNotBeDeleted',
];

/** A message in the result of UndoMatch. */
export interface UndoMatchMessage {
	readonly type: UndoMatchMessageType;
	/** Use this to act on a message. */
	readonly code: UndoMatchMessageCode;
	/** In the language of the user: only for logging or showing to the user. */
	readonly text: string;
	/** Not in use according to the documentation; `null` for `<string xsi:nil="true"/>`. */
	readonly parameters: readonly (string | null)[];
}

/**
 * Twinfield refused to undo a match with one or more error messages. An unknown match number is a
 * {@link MatchNotFoundError}, a subclass.
 */
export class MatchingError extends TwinfieldError {
	override name = 'MatchingError';

	/** The error messages; at least one. */
	readonly messages: readonly UndoMatchMessage[];

	constructor(messages: readonly UndoMatchMessage[], options?: ErrorOptions) {
		const [first] = messages;

		if (first === undefined) {
			throw new TypeError('A matching error needs at least one message.');
		}

		super(
			`UndoMatch: ${first.text} (${first.code})${messages.length > 1 ? ` (and ${messages.length - 1} more errors)` : ''}`,
			options,
		);
		this.messages = messages;
	}
}

/** There is no match set with this number for the dimension (message code `MatchNotFound`). */
export class MatchNotFoundError extends MatchingError {
	override name = 'MatchNotFoundError';
}

export type MatchingEventType = 'Matched' | 'Unmatched';

/**
 * An event of the matching audit trail (REST API): transaction lines that were matched, e.g. an invoice and its
 * payment, or a match that was undone.
 */
export interface MatchingAuditTrailEvent {
	readonly company: CompanyReference;
	/** GUID of the event: unique, use it to skip events you already have. */
	readonly eventId: string;
	readonly eventType: MatchingEventType;
	/** When Twinfield logged the event, in UTC; the audit trail is in this order. */
	readonly logTimestamp: string;
	/** When the event happened, in UTC. */
	readonly eventTimestamp: string;
	/** Code of the user, e.g. `JDOE`. */
	readonly userCode: string;
	/** GUID of the match. */
	readonly matchId: string;
	/** 1 for customers and suppliers, 2 for other dimensions. */
	readonly matchLevel: number;
	/** Code of the dimension the lines are matched on, e.g. customer `1000`. */
	readonly dimensionCode: string;
	/** As in browse data (`fin.trs.line.matchnumber`) and for undoing the match. */
	readonly matchNumber: number;
	/** `yyyy-mm-dd`; `null` for an `Unmatched` event. */
	readonly matchDate: string | null;
	readonly lines: readonly MatchingAuditTrailLine[];
}

/** A transaction line in a matching audit trail event: which line was matched, and for how much. */
export interface MatchingAuditTrailLine {
	/** Day book (transaction type) code, e.g. `VRK`. */
	readonly dayBook: string;
	readonly number: number;
	/** Line ID within the transaction. */
	readonly lineId: number;
	/** In the base currency of the company. */
	readonly matchedAmount: string;
	/** In the currency of the transaction. */
	readonly matchedAmountTransactionCurrency: string;
	/** In the reporting currency; zero when the company has none. */
	readonly matchedAmountReportingCurrency: string;
}

/**
 * The `<match>` request for a company.
 *
 * @throws TypeError For an invalid line, a line of another company, a line that is in the set twice, or a set with
 *   fewer than two lines.
 * @throws RangeError For a transaction or line number below 1.
 * @internal
 */
export function matchXml(input: MatchInput, company: CompanyReference): XmlFragment {
	if (input.lines.length < 2) {
		throw new TypeError('A match set needs at least two lines.');
	}

	const seen = new Set<string>();
	const lines = input.lines.map((line) => {
		const key = `${line.dayBook} ${line.number} ${line.line}`;

		if (seen.has(key)) {
			throw new TypeError(`Line ${line.line} of ${line.dayBook} ${line.number} is already in the match set.`);
		}

		seen.add(key);

		return lineXml(line, company);
	});

	return element(
		'match',
		element(
			'set',
			element('office', company.code),
			element('matchcode', input.matchCode),
			element('matchdate', toXmlDate(input.matchDate, 'Match date')),
			element('lines', lines),
		),
	);
}

function lineXml(line: MatchInputLine, company: CompanyReference): XmlFragment {
	if (line.company !== undefined && line.company.code !== company.code) {
		throw new TypeError(
			`Line ${line.line} of ${line.dayBook} ${line.number} is of company ${line.company.code}, not ${company.code}.`,
		);
	}

	checkCode(line.dayBook);

	if (!Number.isInteger(line.number) || line.number < 1) {
		throw new RangeError(`Transaction number must be 1 or more, ${line.number} given.`);
	}

	if (!Number.isInteger(line.line) || line.line < 1) {
		throw new RangeError(`Line number must be 1 or more, ${line.line} given.`);
	}

	const matchValue =
		line.matchValue === undefined
			? undefined
			: nonZero(line.matchValue, 'A match value', 'leave it out to match the open amount');
	const writeOff = line.writeOff;

	return element(
		'line',
		element('transcode', line.dayBook),
		element('transnumber', line.number),
		element('transline', line.line),
		matchValue === undefined ? undefined : element('matchvalue', matchValue),
		writeOff === undefined
			? undefined
			: elementWithAttributes('writeoff', { type: writeOff.type }, nonZero(writeOff.amount, 'A write-off amount')),
	);
}

function nonZero(amount: string, what: string, hint?: string): string {
	const value = toAmount(amount);

	if (amountToCents(value) === 0n) {
		throw new TypeError(`${what} must not be zero${hint === undefined ? '' : `: ${hint}`}.`);
	}

	return value;
}

/** @internal */
export function undoMatchMessageFromXml(message: ResultReader): UndoMatchMessage {
	return {
		type: message.enum('Type', MESSAGE_TYPES),
		code: message.enum('Code', MESSAGE_CODES),
		text: message.string('Text'),
		parameters: message.list('Parameters', 'string').map((parameter) => (parameter.isNil() ? null : parameter.text())),
	};
}

/** @internal */
export function auditTrailEventFromJson(event: JsonReader, company: CompanyReference): MatchingAuditTrailEvent {
	const eventType = event.enum('eventType', ['Matched', 'Unmatched'] as const);

	return {
		company,
		eventId: event.uuid('eventId'),
		eventType,
		logTimestamp: event.timestamp('logTimestamp'),
		eventTimestamp: event.timestamp('eventTimestamp'),
		userCode: event.string('userCode'),
		matchId: event.uuid('matchId'),
		matchLevel: event.int('matchLevel'),
		dimensionCode: event.string('dimensionCode'),
		matchNumber: event.int('matchNumber'),
		// Unmatched events have no match date.
		matchDate: eventType === 'Unmatched' ? null : matchDate(event),
		lines: event.list('transactionLines').map((line) => ({
			dayBook: line.string('transactionTypeCode'),
			number: line.int('transactionNumber'),
			lineId: line.int('transactionLineId'),
			matchedAmount: line.amount('matchedAmount'),
			matchedAmountTransactionCurrency: line.amount('matchedAmountTransactionCurrency'),
			matchedAmountReportingCurrency: line.amount('matchedAmountReportingCurrency'),
		})),
	};
}

/** `{ year, month, day }` as `yyyy-mm-dd`. */
function matchDate(event: JsonReader): string {
	const date = event.object('matchDate');
	const [year, month, day] = [date.int('year'), date.int('month'), date.int('day')];

	if (!isValidDateTime(year, month, day)) {
		throw event.invalid('matchDate', 'a date');
	}

	return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
