import { CompanyError } from '../company-error.js';
import { isValidDateTime, toXmlDate } from '../dates.js';
import type { SortOrder } from '../office/office.js';
import { formatPeriod, type Period } from '../period/period.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { checkMaxLength } from '../values.js';
import { BrowseResult } from './browse-result.js';

/**
 * Operator of a browse column: how its `from` and `to` values select rows.
 *
 * - `none`: no selection; `from` and `to` are ignored.
 * - `equal`: rows with the `from` value.
 * - `like`: rows matching the pattern in `from`: `*` for any characters, `?` for one.
 * - `between`: rows from `from` up to and including `to`.
 * - `notbetween`: rows outside `from` … `to`.
 *
 * The documentation lists `none`, `equal` and `between`. `like` (in the definitions of 130 and 230) and `notbetween`
 * are not documented but work. `lessthan` (old manual) and `in`/`notin` (named in a Twinfield error message) give a
 * server error, so they are not here.
 */
export type BrowseOperator = 'none' | 'equal' | 'like' | 'between' | 'notbetween';

export const BROWSE_OPERATORS: readonly BrowseOperator[] = ['none', 'equal', 'like', 'between', 'notbetween'];

/** Selection criterion of a browse column: the operator with its `from` and `to` values. */
export interface BrowseCriterion {
	readonly operator: Exclude<BrowseOperator, 'none'>;
	readonly from: string;
	/** Only for `between` and `notbetween`. */
	readonly to: string | null;
}

/** A criterion value: text, a number, or a period (`yyyy/pp`). A regime is a string, e.g. `'Fiscal'`. */
export type BrowseValue = string | number | Period;

interface BrowseQueryState {
	readonly columns: readonly string[];
	/** By field, in the order they were first set. */
	readonly criteria: ReadonlyMap<string, BrowseCriterion>;
	readonly sort: readonly (readonly [string, SortOrder])[];
}

const FIELD = /^[a-z0-9_]+(\.[a-z0-9_]+)+$/i;
const MOMENT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * Immutable query on browse data: which columns you want, and the selection criteria.
 *
 * ```ts
 * const result = await twinfield.company('1000').browse(BrowseCode.GeneralLedgerDetailsV3)
 *   .columns('fin.trs.head.code', 'fin.trs.head.number', 'fin.trs.line.dim1', 'fin.trs.line.valuesigned')
 *   .between('fin.trs.head.yearperiod', '2026/00', '2026/55')
 *   .equal('fin.trs.head.status', 'normal')
 *   .get();
 * ```
 *
 * Every method returns a new query, so a base query can be reused, e.g. for each period.
 *
 * - `columns()` are the fields in the result, in that order. Only ask for the fields you need: Twinfield returns all
 *   rows at once, which can be many megabytes.
 * - A criterion on a field that is not one of the columns only selects: the field is not in the result. Some fields
 *   can only be used like this, e.g. `fin.trs.head.yearperiod` in 030_3: asking for it as column gives a server
 *   error. Fields that are not visible in the browse definition may have this problem.
 * - Twinfield does not apply the default criteria of the browse definition. Without a criterion on
 *   `fin.trs.head.status` you get all transactions, also drafts.
 *
 * The data is that of the company of the client.
 *
 * @see https://developers.twinfield.com/documentation/api/request-data/browse-data/
 */
export class BrowseQuery {
	readonly #twinfield: Twinfield;
	readonly #code: string;
	readonly #state: BrowseQueryState;

	/** @throws TypeError When the code is empty. */
	constructor(
		twinfield: Twinfield,
		code: string,
		state: BrowseQueryState = { columns: [], criteria: new Map(), sort: [] },
	) {
		if (code === '') {
			throw new TypeError('Browse code must not be empty.');
		}

		this.#twinfield = twinfield;
		this.#code = code;
		this.#state = state;
	}

	/** The browse code, e.g. `030_3`. */
	get code(): string {
		return this.#code;
	}

	/**
	 * The fields in the result, in this order, e.g. `columns('fin.trs.head.code', 'fin.trs.head.number')`. Replaces
	 * the columns of the query.
	 *
	 * @throws TypeError For a field that is not like `fin.trs.head.code`, or a field asked for twice.
	 */
	columns(...fields: string[]): BrowseQuery {
		for (const field of fields) {
			checkField(field);
		}

		if (new Set(fields).size !== fields.length) {
			throw new TypeError(`Each browse column can be asked for once, got ${fields.join(', ')}.`);
		}

		return this.#with({ columns: [...fields] });
	}

	/**
	 * Rows where the field has this value, e.g. `equal('fin.trs.head.code', 'VRK')`. Setting a criterion on a field
	 * again replaces it.
	 */
	equal(field: string, value: BrowseValue): BrowseQuery {
		return this.#criterion(field, { operator: 'equal', from: criterionValue('Value', value), to: null });
	}

	/**
	 * Rows where the field matches a pattern: `*` for any characters, `?` for one, e.g.
	 * `like('fin.trs.head.code', 'VRK*')`. Not documented, but the definitions of 130 and 230 use it.
	 */
	like(field: string, pattern: string): BrowseQuery {
		return this.#criterion(field, { operator: 'like', from: criterionValue('Pattern', pattern), to: null });
	}

	/**
	 * Rows where the field is from … to, both included, e.g. `between('fin.trs.head.yearperiod', '2026/00',
	 * '2026/55')` for a whole year.
	 */
	between(field: string, from: BrowseValue, to: BrowseValue): BrowseQuery {
		return this.#criterion(field, {
			operator: 'between',
			from: criterionValue('From', from),
			to: criterionValue('To', to),
		});
	}

	/** Rows where the field is not from … to. Not documented by Twinfield, but it works. */
	notBetween(field: string, from: BrowseValue, to: BrowseValue): BrowseQuery {
		return this.#criterion(field, {
			operator: 'notbetween',
			from: criterionValue('From', from),
			to: criterionValue('To', to),
		});
	}

	/**
	 * Rows where a date field (`yyyymmdd`) is between two days `yyyy-mm-dd`, both included, e.g. `fin.trs.head.date`.
	 *
	 * @throws TypeError When a day is not `yyyy-mm-dd`.
	 */
	betweenDates(field: string, from: string, to: string): BrowseQuery {
		return this.between(field, toXmlDate(from, 'From'), toXmlDate(to, 'To'));
	}

	/**
	 * Rows where a date and time field (`yyyymmddhhmmss`) is between two moments, both included, e.g.
	 * `fin.trs.head.modified` for the transactions changed since the last download. Twinfield uses UTC, so a moment
	 * is a `Date` or an ISO 8601 string with time zone, e.g. `2026-04-28T00:30:00+02:00`; it is converted to UTC.
	 *
	 * @throws TypeError When a moment is an invalid `Date` or a string without time zone.
	 */
	betweenDateTimes(field: string, from: Date | string, to: Date | string): BrowseQuery {
		return this.between(field, utc('From', from), utc('To', to));
	}

	/**
	 * Sorts the result on a field; at most 3 fields, the first one first. Sorting on a field again moves it to the
	 * end.
	 *
	 * Not every browse code sorts: in tests 000 did, 030_3 ignored the sort fields.
	 *
	 * @throws RangeError For a fourth sort field.
	 */
	sortBy(field: string, order: SortOrder = 'ascending'): BrowseQuery {
		checkField(field);

		const sort = [...this.#state.sort.filter(([sorted]) => sorted !== field), [field, order] as const];

		if (sort.length > 3) {
			throw new RangeError('Twinfield sorts browse data on at most 3 fields.');
		}

		return this.#with({ sort });
	}

	/** The ProcessXml request, e.g. to log it or to try it in Postman. */
	toXml(): string {
		const { columns, criteria, sort } = this.#state;
		const column = (field: string, visible: boolean): XmlFragment => {
			const criterion = criteria.get(field);

			// Without <visible> the column only selects; it is not in the result.
			return element(
				'column',
				element('field', field),
				visible ? element('visible', 'true') : undefined,
				criterion === undefined
					? undefined
					: [
							element('operator', criterion.operator),
							element('from', criterion.from),
							criterion.to === null ? undefined : element('to', criterion.to),
						],
			);
		};

		return elementWithAttributes(
			'columns',
			{ code: this.#code, optimize: 'true' },
			sort.length === 0
				? undefined
				: element(
						'sort',
						sort.map(([field, order]) => elementWithAttributes('field', { order }, field)),
					),
			columns.map((field) => column(field, true)),
			[...criteria.keys()].filter((field) => !columns.includes(field)).map((field) => column(field, false)),
		).xml;
	}

	/**
	 * Sends the query and returns all rows.
	 *
	 * @throws TypeError When the query has no columns.
	 * @throws CompanyError When the client has no company.
	 * @throws ProcessXmlError When Twinfield refuses the query, e.g. for an unknown field.
	 */
	async get(signal?: AbortSignal): Promise<BrowseResult> {
		if (this.#state.columns.length === 0) {
			throw new TypeError("Ask for at least one column, e.g. columns('fin.trs.head.code').");
		}

		if (this.#twinfield.companyCode === undefined) {
			throw new CompanyError("Browse data belongs to a company: use company('1000') first.");
		}

		const company = await this.#twinfield.companyReference(signal);
		const result = await this.#twinfield.processXml(this.toXml(), signal);

		return BrowseResult.fromXml(result.reader(), company, this.#state.columns);
	}

	#criterion(field: string, criterion: BrowseCriterion): BrowseQuery {
		checkField(field);

		// Twinfield gives the data of another company with this criterion, not that of the client.
		const company = this.#twinfield.companyCode;

		if (field === 'fin.trs.head.office' && (criterion.operator !== 'equal' || criterion.from !== company)) {
			throw new TypeError(
				`Browse data is that of the company of the client (${company ?? 'none'}): use company() for another ` +
					'company instead of a criterion on fin.trs.head.office.',
			);
		}

		return this.#with({ criteria: new Map([...this.#state.criteria, [field, criterion]]) });
	}

	#with(changes: Partial<BrowseQueryState>): BrowseQuery {
		return new BrowseQuery(this.#twinfield, this.#code, { ...this.#state, ...changes });
	}
}

function checkField(field: string): void {
	if (!FIELD.test(field)) {
		throw new TypeError(`"${field}" is not a browse field, e.g. fin.trs.head.code.`);
	}
}

/**
 * Twinfield allows at most 40 characters (`string(40)`). An empty value is refused: Twinfield requires `to` for
 * `between`, and an empty `from` selects nothing useful.
 */
function criterionValue(what: string, value: BrowseValue): string {
	let text: string;

	if (typeof value === 'object') {
		text = formatPeriod(value);
	} else if (typeof value === 'number') {
		if (!Number.isFinite(value)) {
			throw new TypeError(`${what} value of a browse criterion must be a finite number, ${value} given.`);
		}

		text = String(value);
	} else {
		text = value;
	}

	if (text === '') {
		throw new TypeError(`${what} value of a browse criterion must not be empty.`);
	}

	return checkMaxLength(`${what} value of a browse criterion`, text, 40);
}

/** A moment as `yyyymmddhhmmss` in UTC. */
function utc(what: string, moment: Date | string): string {
	if (typeof moment === 'string') {
		const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] =
			MOMENT.exec(moment)?.slice(1).map(Number) ?? [];

		if (!isValidDateTime(year, month, day, hour, minute, second)) {
			throw new TypeError(
				`${what} must be a Date or yyyy-mm-ddThh:mm:ss with a time zone (Z or ±hh:mm), "${moment}" given.`,
			);
		}
	}

	const date = typeof moment === 'string' ? new Date(moment) : moment;

	if (Number.isNaN(date.getTime())) {
		throw new TypeError(`${what} is not a valid moment.`);
	}

	return date.toISOString().slice(0, 19).replaceAll(/[-:T]/g, '');
}
