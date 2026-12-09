import type {
	TimeAndExpensesDimension,
	TimeAndExpensesDimensionChanges,
	TimeAndExpensesDimensionInput,
} from '../dimension/time-and-expenses.js';
import { TimeAndExpensesDimensionResource } from '../dimension/time-and-expenses-resource.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { Twinfield } from '../twinfield.js';

/**
 * An activity (dimension type `ACT`) as Twinfield returns it, with its time & expenses settings. The name is at
 * most 40 characters; its VAT code goes before the one of the project.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/activities/
 */
export type Activity = TimeAndExpensesDimension;

/** An activity in search results: code and name. Use `get()` for all settings. */
export type ActivitySummary = CodeNameSummary;

/** An activity to create. Settings you leave out are inherited from the project or user level. */
export type ActivityInput = TimeAndExpensesDimensionInput;

/** Changes to an activity for `update()`: a value you leave out keeps its current value, `null` clears it. */
export type ActivityChanges = TimeAndExpensesDimensionChanges;

/**
 * The activities (dimension type `ACT`) of the company: hours in Twinfield Time & Expenses are booked on an activity
 * of a project.
 *
 * ```ts
 * const activities = twinfield.company('1000').activities;
 *
 * const activity = await activities.get('A001');
 * await activities.create({ code: 'A002', name: 'Consultancy', billable: true });
 * await activities.update('A002', { name: 'Development' });
 * await activities.delete('A002');
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/activities/
 */
export class ActivityResource extends TimeAndExpensesDimensionResource {
	constructor(twinfield: Twinfield) {
		super(twinfield, 'ACT', 'Activity', 'Activities', 40);
	}
}
