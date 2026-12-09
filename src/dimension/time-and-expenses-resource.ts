import type { CodeNameSearch } from '../finder/code-name-search.js';
import { type CodeNameSummary, codeNameSummaryMapper } from '../finder/code-name-summary.js';
import type { XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { type DeleteResult, DimensionRequests } from './dimension.js';
import { DimensionAlreadyExistsError, DimensionNotFoundError } from './dimension-errors.js';
import {
	mergeTimeAndExpensesDimension,
	type TimeAndExpensesDimension,
	type TimeAndExpensesDimensionChanges,
	type TimeAndExpensesDimensionInput,
	timeAndExpensesDimensionFromXml,
	timeAndExpensesDimensionXml,
} from './time-and-expenses.js';

/**
 * The resource of activities and projects: the same requests, with their own dimension type and name length.
 *
 * @internal
 */
export abstract class TimeAndExpensesDimensionResource {
	readonly #requests: DimensionRequests;
	readonly #type: string;
	readonly #what: string;
	readonly #maxNameLength: number;

	protected constructor(twinfield: Twinfield, type: string, what: string, plural: string, maxNameLength: number) {
		this.#requests = new DimensionRequests(twinfield, type, what, plural);
		this.#type = type;
		this.#what = what;
		this.#maxNameLength = maxNameLength;
	}

	/** By code and name, e.g. `search('P*').limit(10).get()`. `*` matches anything, `?` one character. */
	search(pattern = '*'): CodeNameSearch<CodeNameSummary> {
		return this.#requests.search(pattern, codeNameSummaryMapper(this.#what.toLowerCase()));
	}

	/** @throws DimensionNotFoundError When there is none with this code. */
	async get(code: string, signal?: AbortSignal): Promise<TimeAndExpensesDimension> {
		const dimension = await this.#requests.read(code, signal);

		return timeAndExpensesDimensionFromXml(dimension, await this.#requests.organisation(signal), this.#type);
	}

	/** `undefined` when there is none with this code. */
	async find(code: string, signal?: AbortSignal): Promise<TimeAndExpensesDimension | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof DimensionNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates it; settings you leave out are inherited. Reads first, so an existing one is never overwritten.
	 *
	 * @throws DimensionAlreadyExistsError When the code is already in use.
	 */
	async create(input: TimeAndExpensesDimensionInput, signal?: AbortSignal): Promise<TimeAndExpensesDimension> {
		this.#xml(input);

		if ((await this.find(input.code, signal)) !== undefined) {
			throw new DimensionAlreadyExistsError(this.#type, input.code);
		}

		return this.save(input, signal);
	}

	/**
	 * Changes it. Reads first: a value you leave out keeps its current value, `null` clears it. A setting you pass
	 * (e.g. `customer`) replaces the current one as a whole, and so do `quantities`.
	 *
	 * @throws DimensionNotFoundError When there is none with this code.
	 */
	async update(
		code: string,
		changes: TimeAndExpensesDimensionChanges,
		signal?: AbortSignal,
	): Promise<TimeAndExpensesDimension> {
		const current = await this.get(code, signal);

		return this.save(mergeTimeAndExpensesDimension(current, changes), signal);
	}

	/**
	 * Creates it, or replaces it when the code exists (one request, no check). Settings you leave out are inherited,
	 * also on an existing one: use `update()` to keep them.
	 */
	async save(input: TimeAndExpensesDimensionInput, signal?: AbortSignal): Promise<TimeAndExpensesDimension> {
		const dimension = await this.#requests.save(this.#xml(input), signal);

		return timeAndExpensesDimensionFromXml(dimension, await this.#requests.organisation(signal), this.#type);
	}

	/**
	 * Deletes it. When it is in use, Twinfield hides it instead.
	 *
	 * @throws DimensionNotFoundError When there is none with this code.
	 */
	delete(code: string, signal?: AbortSignal): Promise<DeleteResult> {
		return this.#requests.delete(code, signal);
	}

	/**
	 * Makes a deleted or hidden one active again.
	 *
	 * @throws DimensionNotFoundError When there is none with this code.
	 */
	activate(code: string, signal?: AbortSignal): Promise<void> {
		return this.#requests.activate(code, signal);
	}

	#xml(input: TimeAndExpensesDimensionInput): XmlFragment {
		return timeAndExpensesDimensionXml(
			this.#type,
			this.#what,
			this.#maxNameLength,
			input,
			this.#requests.companyCode(),
		);
	}
}
