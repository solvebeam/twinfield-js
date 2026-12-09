import { parseIsoDate } from '../dates.js';
import { CommandQueryFaultError } from '../soap/errors.js';
import type { Twinfield } from '../twinfield.js';
import {
	type PeriodDetails,
	type PeriodInput,
	PeriodServiceFaultCode,
	periodOf,
	samePeriod,
	toPeriod,
} from './period.js';
import { PeriodNotFoundError } from './period-not-found-error.js';

const SERVICE = 'PeriodService';

/**
 * The years and periods of the company, through the PeriodService (a Command & Query web service).
 *
 * ```ts
 * const periods = twinfield.company('1000').periods;
 *
 * for (const details of await periods.list(2025)) console.log(details.period, details.name);
 *
 * if (!(await periods.get('2025/01')).open) …
 * await periods.close('2025/01');
 * ```
 *
 * Errors are thrown as `CommandQueryFaultError`, with an `errorCode` from {@link PeriodServiceFaultCode}. All
 * methods need a client with a company.
 *
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/periods
 */
export class PeriodResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** All years of the company, e.g. `[2024, 2025]`. */
	async years(signal?: AbortSignal): Promise<number[]> {
		const result = await this.#twinfield.query(SERVICE, { type: 'GetYears' }, 'GetYearsResult', signal);

		return result.ints('Years');
	}

	/** All periods of a year, also the special ones such as 0 (opening balance). */
	async list(year: number, signal?: AbortSignal): Promise<PeriodDetails[]> {
		const result = await this.#twinfield.query(
			SERVICE,
			{ type: 'GetPeriods', fields: { Year: year } },
			'GetPeriodsResult',
			signal,
		);
		const company = await this.#twinfield.companyReference(signal);

		return result.list('Periods', 'Period').map((period) => {
			const endDate = period.nullableDateTime('EndDate');

			return {
				company,
				// Twinfield does not return the year per period.
				period: periodOf(year, period.int('Number')),
				name: period.nullableString('Name'),
				endDate: endDate === null ? null : endDate.slice(0, 10),
				open: period.bool('Open'),
			};
		});
	}

	/**
	 * The name, end date and status of one period, e.g. the period of a transaction. Reads all periods of the year:
	 * use `list()` for many periods of the same year.
	 *
	 * @throws PeriodNotFoundError When the year does not exist, or has no period with this number.
	 */
	async get(period: PeriodInput, signal?: AbortSignal): Promise<PeriodDetails> {
		const wanted = toPeriod(period);
		let periods: PeriodDetails[];

		try {
			periods = await this.list(wanted.year, signal);
		} catch (error) {
			if (error instanceof CommandQueryFaultError && error.errorCode === PeriodServiceFaultCode.YearNotFound) {
				throw new PeriodNotFoundError(wanted, { cause: error });
			}

			throw error;
		}

		const details = periods.find((candidate) => samePeriod(candidate.period, wanted));

		if (details === undefined) {
			throw new PeriodNotFoundError(wanted);
		}

		return details;
	}

	/** The period, or `undefined` when the year does not exist or has no period with this number. */
	async find(period: PeriodInput, signal?: AbortSignal): Promise<PeriodDetails | undefined> {
		try {
			return await this.get(period, signal);
		} catch (error) {
			if (error instanceof PeriodNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/** Creates a new year with this number of periods, e.g. 12. */
	async createYear(numberOfPeriods: number, signal?: AbortSignal): Promise<void> {
		return this.#process('CreateYear', { NumberOfPeriods: positive(numberOfPeriods) }, signal);
	}

	/** Changes the end date (`yyyy-mm-dd`) of a period. */
	async changeEndDate(period: PeriodInput, endDate: string, signal?: AbortSignal): Promise<void> {
		const { year, number } = toPeriod(period);

		if (parseIsoDate(endDate) === undefined) {
			throw new TypeError(`End date must be a date yyyy-mm-dd, "${endDate}" given.`);
		}

		return this.#process('ChangeEndDate', { EndDate: `${endDate}T00:00:00`, PeriodNumber: number, Year: year }, signal);
	}

	async changeName(period: PeriodInput, name: string, signal?: AbortSignal): Promise<void> {
		const { year, number } = toPeriod(period);

		if (name === '') {
			throw new TypeError('Period name must not be empty.');
		}

		return this.#process('ChangeName', { Name: name, PeriodNumber: number, Year: year }, signal);
	}

	/** Opens a period, so transactions can be posted in it. */
	async open(period: PeriodInput, signal?: AbortSignal): Promise<void> {
		const { year, number } = toPeriod(period);

		return this.#process('OpenPeriod', { PeriodNumber: number, Year: year }, signal);
	}

	/** Closes a period, so no transactions can be posted in it. */
	async close(period: PeriodInput, signal?: AbortSignal): Promise<void> {
		const { year, number } = toPeriod(period);

		return this.#process('ClosePeriod', { PeriodNumber: number, Year: year }, signal);
	}

	/**
	 * Resets the years of the company: deletes all years and creates `newYear` as first year with
	 * `newNumberOfPeriods` periods.
	 */
	async resetYears(newYear: number, newNumberOfPeriods: number, signal?: AbortSignal): Promise<void> {
		return this.#process('ResetYears', { NewNumberOfPeriods: positive(newNumberOfPeriods), NewYear: newYear }, signal);
	}

	/** Deletes a year. Twinfield refuses this (`YearCanNotBeDeleted`) when the year cannot be deleted. */
	async deleteYear(year: number, signal?: AbortSignal): Promise<void> {
		return this.#process('DeleteYear', { Year: year }, signal);
	}

	// Field order follows the WSDL: the service does not accept another order.
	#process(type: string, fields: Record<string, string | number>, signal: AbortSignal | undefined): Promise<void> {
		return this.#twinfield.process(SERVICE, { type, fields }, signal);
	}
}

function positive(numberOfPeriods: number): number {
	if (!Number.isInteger(numberOfPeriods) || numberOfPeriods < 1) {
		throw new RangeError('Number of periods must be at least 1.');
	}

	return numberOfPeriods;
}
