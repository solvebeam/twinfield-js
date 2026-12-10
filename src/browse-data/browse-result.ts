import { isValidDateTime } from '../dates.js';
import { UnexpectedResponseError } from '../errors.js';
import type { CompanyReference } from '../organisation.js';
import { type Period, parsePeriod } from '../period/period.js';
import { childElements, localName, textContent, type XmlNode } from '../process-xml/xml-node.js';
import { XmlReader } from '../process-xml/xml-reader.js';
import type { TransactionLineReference } from '../transaction/transaction-reference.js';

/**
 * The `type` attribute of a column in a browse result (`<th><td type="Value">`). Not documented as a list; these
 * are the types seen in live responses.
 *
 * - `String`: text; can be empty.
 * - `Number`: a whole number, e.g. a year or period number.
 * - `Decimal`: a number, e.g. a transaction number (`202600003`, `-1` for a draft) or a quantity; can be empty.
 * - `Value`: an amount with 2 decimals, e.g. `-121.00`.
 * - `Date`: a date `yyyymmdd`.
 * - `Datetime`: a date and time `yyyymmddhhmmss`, in UTC.
 */
export type BrowseValueType = 'String' | 'Number' | 'Decimal' | 'Value' | 'Date' | 'Datetime';

const VALUE_TYPES: readonly BrowseValueType[] = ['String', 'Number', 'Decimal', 'Value', 'Date', 'Datetime'];

/** A column of a browse result (`<th><td>`): the field and the type of its values. */
export interface BrowseResultColumn {
	/** E.g. `fin.trs.line.valuesigned`. */
	readonly field: string;
	readonly type: BrowseValueType;
}

interface BrowseCell {
	readonly type: BrowseValueType;
	readonly value: string;
	readonly name: string | null;
}

/**
 * Result of a browse query: the columns and all rows. Twinfield returns all rows at once; there is no paging.
 *
 * ```ts
 * for (const row of result) {
 *   console.log(row.string('fin.trs.head.code'), row.amount('fin.trs.line.valuesigned'));
 * }
 * ```
 */
export class BrowseResult implements Iterable<BrowseRow> {
	readonly columns: readonly BrowseResultColumn[];
	readonly rows: readonly BrowseRow[];

	constructor(columns: readonly BrowseResultColumn[], rows: readonly BrowseRow[]) {
		this.columns = columns;
		this.rows = rows;
	}

	/**
	 * From the `<browse>` response of an optimized request (`optimize="true"`): the cells of the rows have no `field`
	 * and `type` attributes, so they are read in the order of `<th>`.
	 *
	 * @param columns The columns asked for, to check the response.
	 * @throws UnexpectedResponseError When the response is not what was asked for.
	 * @internal
	 */
	static fromXml(browse: XmlReader, company: CompanyReference, columns: readonly string[]): BrowseResult {
		if (localName(browse.node) !== 'browse') {
			throw new UnexpectedResponseError(`Expected a <browse> response, got <${localName(browse.node)}>.`);
		}

		const resultColumns = elements(browse.child('th'), 'td').map(
			(td): BrowseResultColumn => ({ field: td.text(), type: td.enumAttribute('type', VALUE_TYPES) }),
		);
		const fields = resultColumns.map((column) => column.field);

		if (fields.length !== columns.length || fields.some((field, index) => field !== columns[index])) {
			throw new UnexpectedResponseError(
				`Asked for the columns ${columns.join(', ')}, got ${fields.length === 0 ? 'none' : fields.join(', ')}.`,
			);
		}

		const rows = elements(browse, 'tr').map((tr) => BrowseRow.fromXml(tr, resultColumns, company));

		checkComplete(browse, rows.length);

		return new BrowseResult(resultColumns, rows);
	}

	get length(): number {
		return this.rows.length;
	}

	[Symbol.iterator](): Iterator<BrowseRow> {
		return this.rows[Symbol.iterator]();
	}
}

/**
 * A row of a browse result. Read a value by its field, with the reader for its type:
 *
 * ```ts
 * row.string('fin.trs.head.code'); // 'VRK'
 * row.int('fin.trs.head.number'); // 202600003
 * row.amount('fin.trs.line.valuesigned'); // '-121.00'
 * row.date('fin.trs.head.date'); // '2026-02-25'
 * row.dateTime('fin.trs.head.modified'); // '2026-02-25T12:33:50Z'
 * row.period('fin.trs.head.yearperiod'); // { year: 2026, number: 3 }
 * row.displayName('fin.trs.head.status'); // 'Final' (in the language of the user)
 * ```
 *
 * A reader throws a `TypeError` for a field that is not a column of the result or has another type, and an
 * `UnexpectedResponseError` for a value that does not fit, e.g. an empty amount.
 */
export class BrowseRow {
	/** The company of the row: always the company of the client. */
	readonly company: CompanyReference;
	/**
	 * The transaction line of the row (`<key>`), e.g. for a shadow database. `null` for browse codes with totals
	 * instead of transaction lines, e.g. 040_1, where `<key>` only has the company.
	 */
	readonly transactionLine: TransactionLineReference | null;
	readonly #cells: ReadonlyMap<string, BrowseCell>;

	constructor(
		company: CompanyReference,
		transactionLine: TransactionLineReference | null,
		cells: ReadonlyMap<string, BrowseCell>,
	) {
		this.company = company;
		this.transactionLine = transactionLine;
		this.#cells = cells;
	}

	/**
	 * @param columns The columns of `<th>`, in order.
	 * @internal
	 */
	static fromXml(tr: XmlReader, columns: readonly BrowseResultColumn[], company: CompanyReference): BrowseRow {
		const tds: XmlNode[] = [];
		let key: XmlReader | undefined;

		for (const child of childElements(tr.node)) {
			const name = localName(child);

			if (name === 'td') {
				tds.push(child);
			} else if (name === 'key') {
				key = new XmlReader(child, `${tr.path}/key`);
			} else {
				throw new UnexpectedResponseError(`${tr.path} contains <${name}>, expected <td> and <key>.`);
			}
		}

		if (tds.length !== columns.length) {
			throw new UnexpectedResponseError(`${tr.path} has ${tds.length} cells, expected ${columns.length}.`);
		}

		if (key === undefined) {
			throw new UnexpectedResponseError(`${tr.path}/key is missing.`);
		}

		const cells = new Map<string, BrowseCell>();

		columns.forEach((column, index) => {
			const td = tds[index] as XmlNode;

			cells.set(column.field, { type: column.type, value: textContent(td), name: td.attributes.name ?? null });
		});

		return new BrowseRow(company, transactionLine(key, company), cells);
	}

	/** Whether the field is a column of the result. */
	has(field: string): boolean {
		return this.#cells.has(field);
	}

	/** All values as Twinfield returned them, by field. */
	values(): Record<string, string> {
		return Object.fromEntries([...this.#cells].map(([field, cell]) => [field, cell.value]));
	}

	/** A value that must not be empty, e.g. the day book `fin.trs.head.code`. */
	string(field: string): string {
		return this.nullableString(field) ?? empty(field);
	}

	/** A value that may be empty (`null`), e.g. the description `fin.trs.line.description`. */
	nullableString(field: string): string | null {
		const { value } = this.#cell(field);

		return value === '' ? null : value;
	}

	/**
	 * A whole number, e.g. the transaction number `fin.trs.head.number` (`-1` for a draft) or the year
	 * `fin.trs.head.year`.
	 */
	int(field: string): number {
		const { value } = this.#typed(field, 'Number', 'Decimal');

		if (!/^-?\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
			throw invalid(field, value, 'a whole number');
		}

		return Number(value);
	}

	/**
	 * A number that may have decimals and may be empty (`null`), e.g. the quantity `fin.trs.line.quantity`. A string,
	 * so no precision is lost.
	 */
	nullableDecimal(field: string): string | null {
		const { value } = this.#typed(field, 'Number', 'Decimal');

		if (value === '') {
			return null;
		}

		if (!/^-?\d+(?:\.\d+)?$/.test(value)) {
			throw invalid(field, value, 'a number');
		}

		return value;
	}

	/** An amount as a string with two decimals, e.g. `fin.trs.line.valuesigned` (negative for credit). */
	amount(field: string): string {
		const { value } = this.#typed(field, 'Value');
		const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value);

		if (match === null) {
			throw invalid(field, value, 'an amount');
		}

		const [, sign = '', whole = '', decimals = ''] = match;

		return `${sign}${whole.replace(/^0+(?=\d)/, '')}.${decimals.padEnd(2, '0')}`;
	}

	/** A date `yyyymmdd` as `yyyy-mm-dd`, e.g. the transaction date `fin.trs.head.date`. */
	date(field: string): string {
		return this.nullableDate(field) ?? empty(field);
	}

	/** A date that may be empty (`null`), e.g. the match date `fin.trs.line.matchdate`. */
	nullableDate(field: string): string | null {
		const { value } = this.#typed(field, 'Date');

		if (value === '') {
			return null;
		}

		const [year = 0, month = 0, day = 0] = /^(\d{4})(\d{2})(\d{2})$/.exec(value)?.slice(1).map(Number) ?? [];

		if (!isValidDateTime(year, month, day)) {
			throw invalid(field, value, 'a date yyyymmdd');
		}

		return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
	}

	/**
	 * A date and time `yyyymmddhhmmss` in UTC, as `yyyy-mm-ddThh:mm:ssZ`, e.g. `fin.trs.head.modified`.
	 * `new Date(row.dateTime(field))` gives the moment.
	 */
	dateTime(field: string): string {
		const { value } = this.#typed(field, 'Datetime');
		const fields = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(value)?.slice(1) ?? [];
		const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = fields.map(Number);

		if (!isValidDateTime(year, month, day, hour, minute, second)) {
			throw invalid(field, value, 'a date and time yyyymmddhhmmss');
		}

		const [date, time] = [value.slice(0, 8), value.slice(8)];

		return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4)}Z`;
	}

	/** A year and period `yyyy/pp`, e.g. `fin.trs.head.yearperiod`. */
	period(field: string): Period {
		const { value } = this.#cell(field);

		try {
			return parsePeriod(value);
		} catch (error) {
			throw new UnexpectedResponseError(`${field} is "${value}", expected a period yyyy/pp.`, { cause: error });
		}
	}

	/**
	 * The value as Twinfield shows it, in the language of the user, when it differs from the value: e.g. `Final` for
	 * status `final`, `Debet` for `debit` and `25/02/2026` for date `20260225`. `null` when Twinfield gives none.
	 */
	displayName(field: string): string | null {
		return this.#cell(field).name;
	}

	#cell(field: string): BrowseCell {
		const cell = this.#cells.get(field);

		if (cell === undefined) {
			throw new TypeError(
				`${field} is not a column of the browse result; the columns are ${[...this.#cells.keys()].join(', ')}.`,
			);
		}

		return cell;
	}

	#typed(field: string, ...types: BrowseValueType[]): BrowseCell {
		const cell = this.#cell(field);

		if (!types.includes(cell.type)) {
			throw new TypeError(`${field} is a ${cell.type} column, not ${types.join(' or ')}.`);
		}

		return cell;
	}
}

function empty(field: string): never {
	throw new UnexpectedResponseError(`${field} is empty.`);
}

function invalid(field: string, value: string, expected: string): UnexpectedResponseError {
	return new UnexpectedResponseError(`${field} is "${value}", expected ${expected}.`);
}

/** The child elements with this name, with their position in the path; `<th>` and `<browse>` have other children. */
function elements(parent: XmlReader, name: string): XmlReader[] {
	return childElements(parent.node)
		.filter((child) => localName(child) === name)
		.map((child, index) => new XmlReader(child, `${parent.path}/${name}[${index + 1}]`));
}

/**
 * Twinfield returns all rows (`first` 1, `last` = `total`; 0, 0, 0 when there are none). Check it anyway: a shadow
 * database must never miss rows without notice.
 */
function checkComplete(browse: XmlReader, count: number): void {
	const first = browse.intAttribute('first');
	const last = browse.intAttribute('last');
	const total = browse.intAttribute('total');
	const [expectedFirst, expectedLast] = total === 0 ? [0, 0] : [1, total];

	if (first !== expectedFirst || last !== expectedLast || count !== total) {
		throw new UnexpectedResponseError(
			`Twinfield returned rows ${first} to ${last} of ${total} (${count} rows), expected all rows.`,
		);
	}
}

/** `<key>` has the office, and for transaction lines also the day book, number and line. */
function transactionLine(key: XmlReader, company: CompanyReference): TransactionLineReference | null {
	const office = key.string('office');

	if (office !== company.code) {
		throw new UnexpectedResponseError(
			`${key.path}/office is ${office}, expected the company of the client, ${company.code}.`,
		);
	}

	const parts = ['code', 'number', 'line'].filter((name) => key.nullableChild(name) !== null);

	if (parts.length === 0) {
		return null;
	}

	if (parts.length !== 3) {
		throw new UnexpectedResponseError(
			`${key.path} has ${parts.join(', ')}, expected code, number and line, or none of them.`,
		);
	}

	const dayBook = key.string('code');
	const number = key.int('number');
	const line = key.int('line');

	if (number < 1 && number !== -1) {
		throw key.child('number').invalid('a transaction number of 1 or more, or -1 for a draft');
	}

	if (line < 1) {
		throw key.child('line').invalid('a line number of 1 or more');
	}

	return { company, dayBook, number, line };
}
