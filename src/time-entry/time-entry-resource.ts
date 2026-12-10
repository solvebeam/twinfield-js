import { CompanyError } from '../company-error.js';
import { UnexpectedResponseError } from '../errors.js';
import { ProcessXmlError, type ProcessXmlMessage, type ProcessXmlResult } from '../process-xml/process-xml.js';
import { containsNode, localName } from '../process-xml/xml-node.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { type TimeEntry, timeEntryFromXml } from './time-entry.js';
import { type TimeEntryInput, timeEntryXml } from './time-entry-input.js';

/** A time entry of `saveMany()` that Twinfield saved. */
export interface SavedTimeEntry {
	readonly saved: true;
	/** Position in the inputs of `saveMany()`, from 0. */
	readonly index: number;
	readonly input: TimeEntryInput;
	readonly timeEntry: TimeEntry;
	readonly warnings: readonly ProcessXmlMessage[];
}

/** A time entry of `saveMany()` that Twinfield refused. */
export interface FailedTimeEntry {
	readonly saved: false;
	/** Position in the inputs of `saveMany()`, from 0. */
	readonly index: number;
	readonly input: TimeEntryInput;
	/** At least one; `path` says where, e.g. `teqs/teq[2]/header/user`. */
	readonly errors: readonly ProcessXmlMessage[];
	readonly warnings: readonly ProcessXmlMessage[];
	/** All errors on one line, e.g. for a log: `path: text; path: text`. */
	readonly message: string;
}

/** The result of `saveMany()`: per input, in the same order, a saved or a failed time entry. */
export interface SaveManyTimeEntriesResult {
	readonly results: readonly (SavedTimeEntry | FailedTimeEntry)[];
	readonly saved: readonly SavedTimeEntry[];
	readonly failed: readonly FailedTimeEntry[];
	readonly allSaved: boolean;
}

/**
 * Time entries of Twinfield Time & Expenses (`teq`): the hours and quantities of a user on a date, on a project
 * and activity.
 *
 * ```ts
 * const entry = await twinfield.company('1000').timeEntries.save({
 *   type: 'direct',
 *   user: 'JDOE',
 *   date: '2026-11-10',
 *   project: 'P0099',
 *   activity: 'A010',
 *   lines: [{ type: 'time', duration: 240, description: 'Deploy' }],
 * });
 *
 * console.log(entry.timeLines[0]?.externalValue, entry.customer);
 * ```
 *
 * The XML web services only save time entries: there is no read or delete.
 *
 * @see https://developers.twinfield.com/documentation/api/projects/time-entries/
 */
export class TimeEntryResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * Saves a time entry and gives it back with the values, rates and customer Twinfield added.
	 *
	 * @throws ProcessXmlError When Twinfield refuses it, e.g. for an unknown user.
	 */
	async save(input: TimeEntryInput, signal?: AbortSignal): Promise<TimeEntry> {
		const result = await this.#send([input], signal);
		const [teq] = this.#entries(result, 1) as [XmlReader];

		return timeEntryFromXml(teq, await this.#twinfield.organisation(signal));
	}

	/**
	 * Saves time entries in one request. Twinfield saves the valid entries even when others fail: the result says
	 * per input which.
	 */
	async saveMany(inputs: readonly TimeEntryInput[], signal?: AbortSignal): Promise<SaveManyTimeEntriesResult> {
		if (inputs.length === 0) {
			return { results: [], saved: [], failed: [], allSaved: true };
		}

		let result: ProcessXmlResult;

		try {
			result = await this.#send(inputs, signal);
		} catch (error) {
			if (!(error instanceof ProcessXmlError)) {
				throw error;
			}

			// Some time entries may have been saved; the result says which.
			result = error.result;
		}

		const entries = this.#entries(result, inputs.length);
		const messages = result.messages();
		const organisation = await this.#twinfield.organisation(signal);
		const results = entries.map((teq, index): SavedTimeEntry | FailedTimeEntry => {
			const own = messages.filter((message) => containsNode(teq.node, message.node));
			const errors = own.filter((message) => message.type === 'error');
			const warnings = own.filter((message) => message.type === 'warning');
			const input = inputs[index] as TimeEntryInput;

			switch (teq.attribute('result')) {
				case '1':
					return { saved: true, index, input, timeEntry: timeEntryFromXml(teq, organisation), warnings };
				case '0':
					return {
						saved: false,
						index,
						input,
						errors,
						warnings,
						message: errors.map((error) => `${error.path}: ${error.text}`).join('; '),
					};
				default:
					throw new UnexpectedResponseError(`${teq.path}/@result is "${teq.attribute('result')}", expected 1 or 0.`);
			}
		});
		const saved = results.filter((item) => item.saved);
		const failed = results.filter((item) => !item.saved);

		return { results, saved, failed, allSaved: failed.length === 0 };
	}

	/** Validates every input before sending anything. */
	async #send(inputs: readonly TimeEntryInput[], signal?: AbortSignal): Promise<ProcessXmlResult> {
		const company = this.#companyCode();
		const request = element(
			'teqs',
			inputs.map((input) => timeEntryXml(input, company)),
		);

		return this.#twinfield.processXml(request, signal);
	}

	#entries(result: ProcessXmlResult, sent: number): XmlReader[] {
		const root = result.reader();

		if (localName(root.node) !== 'teqs') {
			throw new UnexpectedResponseError(`Expected a <teqs> response, got <${localName(root.node)}>.`);
		}

		const entries = root.list('teq');

		if (entries.length !== sent) {
			throw new UnexpectedResponseError(`Sent ${sent} time entries, got ${entries.length} back.`);
		}

		return entries;
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Time entries belong to a company: use company('1000') first.");
		}

		return code;
	}
}
