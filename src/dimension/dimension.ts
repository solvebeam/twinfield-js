import { CompanyError } from '../company-error.js';
import { UnexpectedResponseError } from '../errors.js';
import { CodeNameSearch, type RowMapper } from '../finder/code-name-search.js';
import { FinderType } from '../finder/finder-type.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import { type Period, type PeriodInput, periodOf, toPeriod } from '../period/period.js';
import { ProcessXmlError } from '../process-xml/process-xml.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import { DimensionNotFoundError } from './dimension-errors.js';

/**
 * Status of a dimension (`dimension/@status`). Twinfield hides a dimension instead of deleting it when it is in use;
 * it writes that status as `hide`.
 */
export type DimensionStatus = 'active' | 'deleted' | 'hidden';

/** How Twinfield treats a dimension (`dimension/behaviour`, read-only). */
export type DimensionBehaviour = 'normal' | 'system' | 'template';

/**
 * What Twinfield did with a delete request: `deleted`, or `hidden` when the dimension is in use. `activate()` brings
 * it back in both cases.
 */
export type DeleteResult = 'deleted' | 'hidden';

/** The fields every dimension has, as Twinfield returns them. */
export interface DimensionBase {
	/** Company (office) with its organisation; `company.code` is the office code. */
	readonly company: CompanyReference;
	/** Code in the format of the dimension type of the company, e.g. `100`. */
	readonly code: string;
	/** Unique ID of the dimension, e.g. `5f3c2a1e-7b4d-4e8f-9a6b-1c2d3e4f5a6b`. */
	readonly uid: string;
	readonly name: string;
	readonly status: DimensionStatus;
	/** `true` when the dimension is used, e.g. in a transaction. Deleting it then hides it. */
	readonly inUse: boolean;
	readonly behaviour: DimensionBehaviour;
	/** Number of times the settings were changed. */
	readonly touched: number;
	/**
	 * Last change, `yyyy-mm-ddThh:mm:ss` in the local time of Twinfield. `null` when Twinfield leaves it out: it is
	 * not in every documented save response.
	 */
	readonly modified: string | null;
}

const BEHAVIOURS: readonly DimensionBehaviour[] = ['normal', 'system', 'template'];

/**
 * The fields every dimension has, from a `<dimension>` element of a read or save response.
 *
 * @throws UnexpectedResponseError When the dimension is of another type, or a field is missing or invalid.
 */
export function dimensionBaseFromXml(dimension: XmlReader, organisation: Organisation, type: string): DimensionBase {
	const actualType = dimension.string('type');

	if (actualType !== type) {
		throw dimension.child('type').invalid(type);
	}

	const touched = dimension.int('touched');

	if (touched < 0) {
		throw dimension.child('touched').invalid('0 or more');
	}

	return {
		company: { organisation, code: dimension.string('office') },
		code: dimension.string('code'),
		uid: dimension.string('uid'),
		name: dimension.string('name'),
		status: dimensionStatus(dimension),
		inUse: dimension.bool('inuse'),
		behaviour: dimension.enum('behaviour', BEHAVIOURS),
		touched,
		// Not in the save response of the documentation, but in every read response.
		modified: dimension.nullableChild('modified') === null ? null : dimension.dateTime('modified'),
	};
}

function dimensionStatus(dimension: XmlReader): DimensionStatus {
	const status = dimension.enumAttribute('status', ['active', 'deleted', 'hide']);

	return status === 'hide' ? 'hidden' : status;
}

/**
 * The requests that are the same for every dimension type: search, read, save, delete and activate.
 *
 * @internal
 */
export class DimensionRequests {
	readonly #twinfield: Twinfield;
	/** Dimension type, e.g. `ACT`. */
	readonly type: string;
	/** Name of the dimensions in messages, e.g. `Activities`. */
	readonly #plural: string;
	/** Name of one dimension in messages, e.g. `Activity`. */
	readonly #singular: string;

	constructor(twinfield: Twinfield, type: string, singular: string, plural: string) {
		this.#twinfield = twinfield;
		this.type = type;
		this.#singular = singular;
		this.#plural = plural;
	}

	/** A Finder search on code and name for this dimension type. */
	search<T>(pattern: string, mapRow: RowMapper<T, CompanyReference>): CodeNameSearch<T> {
		const query = this.#twinfield.finder(FinderType.Dimensions).option('dimtype', this.type).pattern(pattern);

		return CodeNameSearch.forCompany(query, mapRow);
	}

	/**
	 * The `<dimension>` element of the dimension.
	 *
	 * @throws DimensionNotFoundError When there is no dimension with this code.
	 */
	async read(code: string, signal?: AbortSignal): Promise<XmlReader> {
		const request = element(
			'read',
			element('type', 'dimensions'),
			element('office', this.companyCode()),
			element('dimtype', this.type),
			element('code', code),
		);

		return this.#send(request, code, signal);
	}

	/**
	 * Sends a `<dimension>` request and returns the `<dimension>` element of the response.
	 *
	 * Errors are not mapped to `DimensionNotFoundError`: saving creates a missing dimension, so an error on the code
	 * (e.g. a code outside the code format) is a refusal, not "not found".
	 *
	 * @throws ProcessXmlError When Twinfield refuses the dimension.
	 */
	async save(request: XmlFragment, signal?: AbortSignal): Promise<XmlReader> {
		return (await this.#twinfield.processXml(request, signal)).reader();
	}

	/**
	 * Deletes the dimension. When it is in use, Twinfield hides it instead.
	 *
	 * @throws DimensionNotFoundError When there is no dimension with this code.
	 */
	async delete(code: string, signal?: AbortSignal): Promise<DeleteResult> {
		const status = await this.#changeStatus(code, 'deleted', signal);

		if (status === 'active') {
			throw new UnexpectedResponseError(`${this.#singular} ${code} is still active after deleting it.`);
		}

		return status;
	}

	/**
	 * Makes a deleted or hidden dimension active again.
	 *
	 * @throws DimensionNotFoundError When there is no dimension with this code.
	 */
	async activate(code: string, signal?: AbortSignal): Promise<void> {
		await this.#changeStatus(code, 'active', signal);
	}

	/**
	 * The company code of the client.
	 *
	 * @throws CompanyError When the client has no company.
	 */
	companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError(`${this.#plural} belong to a company: use company('1000') first.`);
		}

		return code;
	}

	/** The organisation of the access token, for the objects of the responses. */
	organisation(signal?: AbortSignal): Promise<Organisation> {
		return this.#twinfield.organisation(signal);
	}

	async #changeStatus(code: string, status: 'active' | 'deleted', signal?: AbortSignal): Promise<DimensionStatus> {
		const request = elementWithAttributes(
			'dimension',
			{ status },
			element('office', this.companyCode()),
			element('type', this.type),
			element('code', code),
		);

		return dimensionStatus(await this.#send(request, code, signal));
	}

	async #send(request: XmlFragment, code: string, signal?: AbortSignal): Promise<XmlReader> {
		try {
			return (await this.#twinfield.processXml(request, signal)).reader();
		} catch (error) {
			if (error instanceof ProcessXmlError) {
				throw DimensionNotFoundError.fromProcessXml(error, this.type, code) ?? error;
			}

			throw error;
		}
	}
}

/**
 * The value of an element that clears it when `null`: Twinfield clears a value when the element is empty.
 *
 * @internal
 */
export function clearable(name: string, value: string | null | undefined): XmlFragment | undefined {
	return value === undefined ? undefined : element(name, value ?? '');
}

/**
 * A period from a year and period element; Twinfield uses year 0 for "no limit".
 *
 * @internal
 */
export function periodFromXml(dimension: XmlReader, yearElement: string, periodElement: string): Period | null {
	const year = dimension.int(yearElement);

	if (year === 0) {
		return null;
	}

	try {
		return periodOf(year, dimension.int(periodElement));
	} catch (error) {
		throw new UnexpectedResponseError(
			`${dimension.path}/${yearElement} and ${periodElement} are no period: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	}
}

/**
 * `beginperiod` and `beginyear` (or `end…`); 0 for no limit.
 *
 * @internal
 */
export function periodXml(prefix: 'begin' | 'end', period: PeriodInput | null | undefined): XmlFragment[] | undefined {
	if (period === undefined) {
		return undefined;
	}

	const { year, number } = period === null ? { year: 0, number: 0 } : toPeriod(period);

	return [element(`${prefix}period`, String(number)), element(`${prefix}year`, String(year))];
}
