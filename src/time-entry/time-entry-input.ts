import { toXmlDate } from '../dates.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import { checkCode } from '../values.js';
import type { TimeEntryType } from './time-entry.js';

/** A time line (`<line type="TIME">`) to send. */
export interface TimeLineInput {
	readonly type: 'time';
	/**
	 * The duration as Twinfield takes it, a whole number from 1. The Twinfield documentation calls it hours, but its
	 * own example fits minutes (`240` at a rate per 15 units).
	 */
	readonly duration: number;
	readonly description?: string;
	/** Left out: Twinfield decides, from the project, activity or rate. */
	readonly billable?: boolean;
	/** Rate code, e.g. `T001`; left out: Twinfield takes the default rate. */
	readonly rate?: string;
}

/** A quantity line (`<line type="QUANTITY">`) to send, e.g. kilometres. */
export interface QuantityLineInput {
	readonly type: 'quantity';
	/** The number of units, e.g. `'1.5'`: a string of 0 or more with a dot, never a float. */
	readonly quantity: string;
	/** Rate code, e.g. `KM`; left out: Twinfield takes the default rate. */
	readonly rate?: string;
	/** Left out: Twinfield decides, from the project, activity or rate. */
	readonly billable?: boolean;
}

/**
 * The time of a user on a date, to save:
 *
 * ```ts
 * const input: TimeEntryInput = {
 *   type: 'direct',
 *   user: 'JDOE',
 *   date: '2026-11-10',
 *   project: 'P0099',
 *   activity: 'A010',
 *   lines: [
 *     { type: 'time', duration: 240, description: 'Deploy' },
 *     { type: 'quantity', quantity: '1.5', rate: 'KM' },
 *   ],
 * };
 * ```
 */
export interface TimeEntryInput {
	readonly type: TimeEntryType;
	/** Code of the user the time is entered for. */
	readonly user: string;
	/** `yyyy-mm-dd`. */
	readonly date: string;
	/** Project code (`prj1`); required for `direct` time. */
	readonly project?: string;
	/** Activity code (`prj2`); required for `direct` time. */
	readonly activity?: string;
	/** At least one. */
	readonly lines: readonly (TimeLineInput | QuantityLineInput)[];
}

const WIRE_TYPES: Readonly<Record<TimeEntryType, string>> = {
	direct: 'DIRECT',
	indirect: 'INDIRECT',
	personal: 'PERSONAL',
};

/**
 * @internal The `<teq>` of an input, for the given company.
 *
 * @throws TypeError|RangeError For an invalid input.
 */
export function timeEntryXml(input: TimeEntryInput, company: string): XmlFragment {
	const type = WIRE_TYPES[input.type];

	if (type === undefined) {
		throw new TypeError(`Time entry type must be direct, indirect or personal, "${String(input.type)}" given.`);
	}

	checkCode(input.user);

	for (const code of [input.project, input.activity]) {
		if (code !== undefined) {
			checkCode(code);
		}
	}

	if (input.type === 'direct' && (input.project === undefined || input.activity === undefined)) {
		throw new TypeError('A direct time entry needs a project and an activity.');
	}

	if (input.lines.length === 0) {
		throw new RangeError('A time entry needs at least one time or quantity line.');
	}

	return element(
		'teq',
		element(
			'header',
			element('office', company),
			element('code', type),
			element('user', input.user),
			element('date', toXmlDate(input.date, 'Time entry date')),
			input.project === undefined ? undefined : element('prj1', input.project),
			input.activity === undefined ? undefined : element('prj2', input.activity),
		),
		element('lines', ...input.lines.map(lineXml)),
	);
}

function lineXml(line: TimeLineInput | QuantityLineInput): XmlFragment {
	if (line.rate !== undefined) {
		checkCode(line.rate);
	}

	switch (line.type) {
		case 'time':
			if (!Number.isInteger(line.duration) || line.duration < 1) {
				throw new RangeError(`Duration must be a whole number of 1 or more, ${line.duration} given.`);
			}

			return elementWithAttributes(
				'line',
				{ type: 'TIME' },
				element('duration', String(line.duration)),
				line.description === undefined || line.description === ''
					? undefined
					: element('description', line.description),
				line.billable === undefined ? undefined : element('billable', line.billable ? '1' : '0'),
				line.rate === undefined ? undefined : element('ratecode', line.rate),
			);
		case 'quantity':
			if (!/^\d+(\.\d+)?$/.test(line.quantity)) {
				throw new TypeError(
					`"${line.quantity}" is not a quantity: use a numeric string of 0 or more with a dot, e.g. "1.5".`,
				);
			}

			return elementWithAttributes(
				'line',
				{ type: 'QUANTITY' },
				element('value1', line.quantity),
				line.rate === undefined ? undefined : element('ratecode1', line.rate),
				line.billable === undefined ? undefined : element('billable1', line.billable ? '1' : '0'),
			);
		default:
			throw new TypeError(`Line type must be time or quantity, "${String((line as { type: unknown }).type)}" given.`);
	}
}
