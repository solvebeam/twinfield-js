import { type DeleteResult, DimensionRequests } from '../dimension/dimension.js';
import { DimensionAlreadyExistsError, DimensionNotFoundError } from '../dimension/dimension-errors.js';
import type { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import type { Twinfield } from '../twinfield.js';
import {
	type CostCenter,
	type CostCenterChanges,
	type CostCenterInput,
	type CostCenterSummary,
	costCenterFromXml,
	costCenterXml,
} from './cost-center.js';

/**
 * The cost centers (dimension type `KPL`) of the company: the second dimension (`dim2`) of transaction lines on
 * profit and loss accounts.
 *
 * ```ts
 * const costCenters = twinfield.company('1000').costCenters;
 *
 * for await (const summary of costCenters.search()) console.log(summary.code, summary.name);
 *
 * const costCenter = await costCenters.get('100');
 * await costCenters.create({ code: '200', name: 'Marketing' });
 * await costCenters.update('200', { name: 'Sales & marketing' });
 * await costCenters.delete('200'); // 'deleted', or 'hidden' when it is in use
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/cost-centers/
 */
export class CostCenterResource {
	readonly #requests: DimensionRequests;

	constructor(twinfield: Twinfield) {
		this.#requests = new DimensionRequests(twinfield, 'KPL', 'Cost center', 'Cost centers');
	}

	/** Cost centers by code and name, e.g. `search('1*').inCode().get()`. `*` matches anything, `?` one character. */
	search(pattern = '*'): CodeNameSearch<CostCenterSummary> {
		return this.#requests.search(pattern, codeNameSummaryMapper('cost center'));
	}

	/** @throws DimensionNotFoundError When there is no cost center with this code. */
	async get(code: string, signal?: AbortSignal): Promise<CostCenter> {
		const dimension = await this.#requests.read(code, signal);

		return costCenterFromXml(dimension, await this.#requests.organisation(signal));
	}

	/** The cost center, or `undefined` when there is no cost center with this code. */
	async find(code: string, signal?: AbortSignal): Promise<CostCenter | undefined> {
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
	 * Creates a cost center. Reads first, so an existing cost center is never overwritten.
	 *
	 * @throws DimensionAlreadyExistsError When the code is already in use.
	 */
	async create(costCenter: CostCenterInput, signal?: AbortSignal): Promise<CostCenter> {
		costCenterXml(costCenter, this.#requests.companyCode());

		if ((await this.find(costCenter.code, signal)) !== undefined) {
			throw new DimensionAlreadyExistsError('KPL', costCenter.code);
		}

		return this.save(costCenter, signal);
	}

	/**
	 * Changes a cost center. Reads first: a value you leave out keeps its current value.
	 *
	 * @throws DimensionNotFoundError When there is no cost center with this code.
	 */
	async update(code: string, changes: CostCenterChanges, signal?: AbortSignal): Promise<CostCenter> {
		const current = await this.get(code, signal);

		return this.save({ code, name: changes.name ?? current.name }, signal);
	}

	/** Creates the cost center, or replaces it when the code exists (one request, no check). */
	async save(costCenter: CostCenterInput, signal?: AbortSignal): Promise<CostCenter> {
		const dimension = await this.#requests.save(costCenterXml(costCenter, this.#requests.companyCode()), signal);

		return costCenterFromXml(dimension, await this.#requests.organisation(signal));
	}

	/**
	 * Deletes the cost center. When it is used in a transaction, Twinfield hides it instead.
	 *
	 * @throws DimensionNotFoundError When there is no cost center with this code.
	 */
	delete(code: string, signal?: AbortSignal): Promise<DeleteResult> {
		return this.#requests.delete(code, signal);
	}

	/**
	 * Makes a deleted or hidden cost center active again.
	 *
	 * @throws DimensionNotFoundError When there is no cost center with this code.
	 */
	activate(code: string, signal?: AbortSignal): Promise<void> {
		return this.#requests.activate(code, signal);
	}
}
