import type { CompanyReference } from '../organisation.js';

/**
 * A year and period, e.g. `2026/11`, as in transactions (`<period>`) and browse data (`fin.trs.head.yearperiod`).
 * Plain data, so it survives JSON; build it with {@link periodOf} or {@link parsePeriod}.
 */
export interface Period {
	readonly year: number;
	/** 1–12 for a year with 12 periods; 0 is the opening balance, 55 the preceding journal entries. */
	readonly number: number;
}

/**
 * `periodOf(2026, 11)`.
 *
 * @throws RangeError When the year is not 1000–9999 or the number not 0–99.
 */
export function periodOf(year: number, number: number): Period {
	if (!Number.isInteger(year) || !Number.isInteger(number) || year < 1000 || year > 9999 || number < 0 || number > 99) {
		throw new RangeError(`${year}/${number} is not a period yyyy/pp.`);
	}

	return { year, number };
}

/**
 * `parsePeriod('2026/11')`; also `2026/1`.
 *
 * @throws RangeError When the value is not `yyyy/p` or `yyyy/pp`.
 */
export function parsePeriod(period: string): Period {
	const match = /^(\d{4})\/(\d{1,2})$/.exec(period);

	if (match === null) {
		throw new RangeError(`"${period}" is not a period yyyy/p or yyyy/pp.`);
	}

	return periodOf(Number(match[1]), Number(match[2]));
}

/** `yyyy/pp`, e.g. `2026/03`, as Twinfield writes it. */
export function formatPeriod(period: Period): string {
	return `${String(period.year).padStart(4, '0')}/${String(period.number).padStart(2, '0')}`;
}

export function samePeriod(a: Period, b: Period): boolean {
	return a.year === b.year && a.number === b.number;
}

/** Whether `a` comes before `b`: an earlier year, or an earlier period in the same year. */
export function isPeriodBefore(a: Period, b: Period): boolean {
	return a.year < b.year || (a.year === b.year && a.number < b.number);
}

/** A period, or a string `yyyy/pp` that is parsed with {@link parsePeriod}. */
export type PeriodInput = Period | string;

export function toPeriod(period: PeriodInput): Period {
	return typeof period === 'string' ? parsePeriod(period) : periodOf(period.year, period.number);
}

/** A period of a financial year with its name, end date and status, as the PeriodService returns it. */
export interface PeriodDetails {
	/** The company (office) with its organisation. */
	readonly company: CompanyReference;
	readonly period: Period;
	/**
	 * The name in the language of the company, e.g. `januari 2025`. `null` when the period has no name: Twinfield
	 * returns an empty `<Name/>` for all periods of some (often older) years.
	 */
	readonly name: string | null;
	/**
	 * The last day of the period, `yyyy-mm-dd`. `null` for special periods such as 0 (opening balance) and 55
	 * (preceding journal entries).
	 */
	readonly endDate: string | null;
	/** Whether transactions can be posted in the period. */
	readonly open: boolean;
}

/**
 * Error codes of the PeriodService, in `CommandQueryFaultError.errorCode`:
 * `error.errorCode === PeriodServiceFaultCode.YearNotFound`.
 */
export const PeriodServiceFaultCode = {
	YearNotFound: 'YearNotFound',
	PeriodNotFound: 'PeriodNotFound',
	YearCanNotBeDeleted: 'YearCanNotBeDeleted',
	InvalidNumberOfPeriods: 'InvalidNumberOfPeriods',
	YearCanNotBeCreated: 'YearCanNotBeCreated',
	EndDateCanNotBeChanged: 'EndDateCanNotBeChanged',
	NameCanNotBeChanged: 'NameCanNotBeChanged',
	PeriodCanNotBeOpened: 'PeriodCanNotBeOpened',
	PeriodCanNotBeClosed: 'PeriodCanNotBeClosed',
} as const;

export type PeriodServiceFaultCode = (typeof PeriodServiceFaultCode)[keyof typeof PeriodServiceFaultCode];
