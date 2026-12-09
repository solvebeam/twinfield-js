import { CompanyError } from '../company-error.js';
import { UnexpectedResponseError } from '../errors.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	changedDimensions,
	type DimensionGroup,
	type DimensionGroupChanges,
	type DimensionGroupInput,
	type DimensionGroupSummary,
	dimensionGroupFromXml,
	dimensionGroupXml,
} from './dimension-group.js';
import { DimensionGroupAlreadyExistsError, DimensionGroupNotFoundError } from './dimension-group-errors.js';

/**
 * Dimension groups of the company: named sets of dimensions, e.g. a group of customers or of cost centers, to filter
 * dimension searches and reports on.
 *
 * ```ts
 * const groups = twinfield.company('1000').dimensionGroups;
 *
 * for await (const summary of groups.search().dimensionType('DEB')) console.log(summary.code, summary.name);
 *
 * const group = await groups.get('NL-CUSTOMERS');
 *
 * await groups.create({ code: 'KEY-ACCOUNTS', name: 'Key accounts', dimensions: [{ type: 'DEB', code: '1000' }] });
 * await groups.update('KEY-ACCOUNTS', { add: [{ type: 'DEB', code: '1003' }], remove: [{ type: 'DEB', code: '1000' }] });
 * await groups.delete('KEY-ACCOUNTS');
 * ```
 *
 * Twinfield has no `<read>` for dimension groups, and a `<dimensiongroup>` request for an unknown code creates it
 * (named after its code), also when it only reads or deletes. So `get()`, `update()` and `delete()` first check in
 * the Finder that the code exists: a read never creates a group.
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/dimension-groups/
 */
export class DimensionGroupResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * Dimension groups by code and name, e.g. `search('NL*').inCode().get()`, or only the groups with dimensions of
	 * one type: `search().dimensionType('DEB')`. `*` matches anything, `?` one character. Finder type `GRP`; deleted
	 * groups are not in the results.
	 */
	search(pattern = '*'): CodeNameSearch<DimensionGroupSummary> {
		const query = this.#twinfield.finder(FinderType.DimensionGroups).pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('dimension group'));
	}

	/** Whether the company has an active dimension group with exactly this code (one Finder request). */
	async exists(code: string, signal?: AbortSignal): Promise<boolean> {
		const page = await this.search(code).inCode().get(signal);

		return page.items.some((summary) => summary.code === code);
	}

	/**
	 * The group with its dimensions. Two requests: a Finder check, then the group itself.
	 *
	 * @throws DimensionGroupNotFoundError When there is no (active) group with this code.
	 */
	async get(code: string, signal?: AbortSignal): Promise<DimensionGroup> {
		await this.#assertExists(code, signal);

		return this.#send(element('dimensiongroup', element('office', this.#companyCode()), element('code', code)), signal);
	}

	/** The group, or `undefined` when there is no (active) group with this code. */
	async find(code: string, signal?: AbortSignal): Promise<DimensionGroup | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof DimensionGroupNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates a group. Checks first, so an existing group is never overwritten. The code of a deleted group can be
	 * used again: Twinfield then makes it active with the values of the input.
	 *
	 * @throws DimensionGroupAlreadyExistsError When the code is already in use.
	 * @throws ProcessXmlError When Twinfield refuses the group, e.g. an unknown dimension.
	 */
	async create(group: DimensionGroupInput, signal?: AbortSignal): Promise<DimensionGroup> {
		const request = dimensionGroupXml(group, this.#companyCode());

		if (await this.exists(group.code, signal)) {
			throw new DimensionGroupAlreadyExistsError(group.code);
		}

		return this.#send(request, signal);
	}

	/**
	 * Changes a group. Reads first: a value you leave out keeps its current value, and so do the dimensions you do not
	 * add or remove.
	 *
	 * @throws DimensionGroupNotFoundError When there is no (active) group with this code.
	 * @throws ProcessXmlError When Twinfield refuses the group, e.g. an unknown dimension.
	 */
	async update(code: string, changes: DimensionGroupChanges, signal?: AbortSignal): Promise<DimensionGroup> {
		const current = await this.get(code, signal);

		return this.save(
			{
				code,
				name: changes.name ?? current.name,
				shortName: changes.shortName === undefined ? current.shortName : changes.shortName,
				dimensions: changedDimensions(current.dimensions, changes),
			},
			signal,
		);
	}

	/**
	 * Creates the group, or replaces it when the code exists (one request, no check).
	 *
	 * @throws ProcessXmlError When Twinfield refuses the group, e.g. an unknown dimension.
	 */
	async save(group: DimensionGroupInput, signal?: AbortSignal): Promise<DimensionGroup> {
		return this.#send(dimensionGroupXml(group, this.#companyCode()), signal);
	}

	/**
	 * Deletes the group. Three requests: a Finder check, emptying the group, and the delete.
	 *
	 * Twinfield keeps the code of a deleted group on its dimensions (e.g. in the groups of a customer), so the group
	 * is emptied first: afterwards no dimension refers to it.
	 *
	 * @throws DimensionGroupNotFoundError When there is no (active) group with this code.
	 */
	async delete(code: string, signal?: AbortSignal): Promise<void> {
		await this.#assertExists(code, signal);

		const company = this.#companyCode();
		// Only <dimensions/>: Twinfield keeps the name and short name.
		const empty = element('dimensiongroup', element('office', company), element('code', code), element('dimensions'));

		if ((await this.#send(empty, signal)).dimensions.length > 0) {
			throw new UnexpectedResponseError(`Dimension group ${code} still has dimensions after emptying it.`);
		}

		const request = elementWithAttributes(
			'dimensiongroup',
			{ status: 'deleted' },
			element('office', company),
			element('code', code),
		);
		const group = await this.#send(request, signal);

		if (group.status !== 'deleted') {
			throw new UnexpectedResponseError(`Dimension group ${code} is still ${group.status} after deleting it.`);
		}
	}

	async #assertExists(code: string, signal?: AbortSignal): Promise<void> {
		this.#companyCode();

		if (!(await this.exists(code, signal))) {
			throw new DimensionGroupNotFoundError(code);
		}
	}

	async #send(request: XmlFragment, signal?: AbortSignal): Promise<DimensionGroup> {
		const result = await this.#twinfield.processXml(request, signal);

		return dimensionGroupFromXml(result.reader(), await this.#twinfield.organisation(signal));
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Dimension groups belong to a company: use company('1000') first.");
		}

		return code;
	}
}
