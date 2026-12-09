import { TwinfieldError } from '../errors.js';
import { formatPeriod, type Period } from './period.js';

/**
 * The company has no such period: the year does not exist (PeriodService fault `YearNotFound`), or the year has
 * no period with this number.
 */
export class PeriodNotFoundError extends TwinfieldError {
	override name = 'PeriodNotFoundError';

	readonly period: Period;

	constructor(period: Period, options?: ErrorOptions) {
		super(`Period ${formatPeriod(period)} not found.`, options);
		this.period = period;
	}
}
