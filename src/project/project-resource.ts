import type {
	TimeAndExpensesDimension,
	TimeAndExpensesDimensionChanges,
	TimeAndExpensesDimensionInput,
} from '../dimension/time-and-expenses.js';
import { TimeAndExpensesDimensionResource } from '../dimension/time-and-expenses-resource.js';
import type { CodeNameSummary } from '../finder/code-name-summary.js';
import type { Twinfield } from '../twinfield.js';

/**
 * A project (dimension type `PRJ`) as Twinfield returns it, with its time & expenses settings. The name is at most
 * 80 characters; the VAT code applies to all activities of the project that have no VAT code of their own.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/projects/
 */
export type Project = TimeAndExpensesDimension;

/** A project in search results: code and name. Use `get()` for all settings. */
export type ProjectSummary = CodeNameSummary;

/**
 * A project to create. Settings you leave out are inherited from the activity or user level. Twinfield links every
 * project to a customer: set it here, or leave it inherited so the customer of the activity is used.
 */
export type ProjectInput = TimeAndExpensesDimensionInput;

/** Changes to a project for `update()`: a value you leave out keeps its current value, `null` clears it. */
export type ProjectChanges = TimeAndExpensesDimensionChanges;

/**
 * The projects (dimension type `PRJ`) of the company: in Twinfield Time & Expenses, hours are booked on an activity
 * of a project. In the ledger, projects are dimensions at level 3.
 *
 * ```ts
 * const projects = twinfield.company('1000').projects;
 *
 * for await (const summary of projects.search()) console.log(summary.code, summary.name);
 *
 * const project = await projects.get('P0001');
 * await projects.create({
 * 	code: 'P0100',
 * 	name: 'Website redesign',
 * 	customer: { code: '1010', change: 'disallow' },
 * 	rate: 'T001',
 * 	billable: true,
 * });
 * await projects.update('P0100', { validTill: '2026-12-31' });
 * await projects.delete('P0100');
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/projects/
 */
export class ProjectResource extends TimeAndExpensesDimensionResource {
	constructor(twinfield: Twinfield) {
		super(twinfield, 'PRJ', 'Project', 'Projects', 80);
	}
}
