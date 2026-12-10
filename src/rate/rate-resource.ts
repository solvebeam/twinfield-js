import { CompanyError } from '../company-error.js';
import type { DeleteResult } from '../dimension/dimension.js';
import { UnexpectedResponseError } from '../errors.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { ProcessXmlError, type ProcessXmlResult } from '../process-xml/process-xml.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	mergeRate,
	type Rate,
	type RateChanges,
	type RateInput,
	type RateStatus,
	type RateSummary,
	rateFromXml,
	rateStatusFromXml,
	rateXml,
} from './rate.js';
import { RateAlreadyExistsError, RateNotFoundError } from './rate-errors.js';

/**
 * Rates of Twinfield Time & Expenses: the cost and selling price of an hour or of a quantity such as a kilometre,
 * per date range. Activities, projects and their quantities refer to a rate by its code.
 *
 * ```ts
 * const rates = twinfield.company('1000').rates;
 *
 * for await (const summary of rates.search().rateType('time')) console.log(summary.code, summary.name);
 *
 * const rate = await rates.get('CONSULT');
 * await rates.create({
 *   code: 'KM',
 *   name: 'Kilometres',
 *   type: 'quantity',
 *   prices: [{ from: '2026-01-01', internal: '0.15', external: '0.23' }],
 * });
 * await rates.update('CONSULT', { newPrice: { from: '2026-07-01', internal: '60', external: '105' } });
 * await rates.delete('KM'); // 'deleted', or 'hidden' when it is in use
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/rates/
 */
export class RateResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** Rates by code and name, e.g. `search('T*').rateType('time').get()`. Finder type `TRT`. */
	search(pattern = '*'): CodeNameSearch<RateSummary> {
		const query = this.#twinfield.finder(FinderType.Rates).pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('rate'));
	}

	/**
	 * The rate with all its prices.
	 *
	 * @throws RateNotFoundError When there is no rate with this code.
	 */
	async get(code: string, signal?: AbortSignal): Promise<Rate> {
		const company = this.#companyCode();
		const request = element('read', element('type', 'projectrate'), element('office', company), element('code', code));
		const result = await this.#send(request, code, signal);

		return rateFromXml(result.reader(), await this.#twinfield.companyReference(signal));
	}

	/** The rate, or `undefined` when there is no rate with this code. */
	async find(code: string, signal?: AbortSignal): Promise<Rate | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof RateNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates a rate. Reads first, so an existing rate is never overwritten.
	 *
	 * @throws RateAlreadyExistsError When the code is already in use.
	 */
	async create(rate: RateInput, signal?: AbortSignal): Promise<Rate> {
		rateXml(rate, this.#companyCode());

		if ((await this.find(rate.code, signal)) !== undefined) {
			throw new RateAlreadyExistsError(rate.code);
		}

		return this.save(rate, signal);
	}

	/**
	 * Changes a rate. Reads it first: the values and prices you leave out are kept, and the saved prices keep their
	 * line IDs.
	 *
	 * @throws RateNotFoundError When there is no rate with this code.
	 */
	async update(code: string, changes: RateChanges, signal?: AbortSignal): Promise<Rate> {
		return this.save(mergeRate(await this.get(code, signal), changes), signal);
	}

	/**
	 * Creates the rate, or saves over it when the code exists (no existence check). Reads it back afterwards, so you
	 * always get the complete rate.
	 */
	async save(rate: RateInput, signal?: AbortSignal): Promise<Rate> {
		// Saving creates a missing rate, so errors are not mapped to RateNotFoundError.
		await this.#twinfield.processXml(rateXml(rate, this.#companyCode()), signal);

		return this.get(rate.code, signal);
	}

	/**
	 * Deletes the rate. When it is in use, Twinfield hides it instead.
	 *
	 * @throws RateNotFoundError When there is no rate with this code.
	 */
	async delete(code: string, signal?: AbortSignal): Promise<DeleteResult> {
		const status = await this.#changeStatus(code, 'deleted', signal);

		if (status === 'active') {
			throw new UnexpectedResponseError(`Rate ${code} is still active after deleting it.`);
		}

		return status;
	}

	/**
	 * Makes a deleted or hidden rate active again.
	 *
	 * @throws RateNotFoundError When there is no rate with this code.
	 */
	async activate(code: string, signal?: AbortSignal): Promise<void> {
		await this.#changeStatus(code, 'active', signal);
	}

	async #changeStatus(code: string, status: 'active' | 'deleted', signal?: AbortSignal): Promise<RateStatus> {
		const request = elementWithAttributes(
			'projectrate',
			{ status },
			element('office', this.#companyCode()),
			element('code', code),
		);

		return rateStatusFromXml((await this.#send(request, code, signal)).reader());
	}

	async #send(request: XmlFragment, code: string, signal?: AbortSignal): Promise<ProcessXmlResult> {
		try {
			return await this.#twinfield.processXml(request, signal);
		} catch (error) {
			if (error instanceof ProcessXmlError) {
				throw RateNotFoundError.fromProcessXml(error, code) ?? error;
			}

			throw error;
		}
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Rates belong to a company: use company('1000') first.");
		}

		return code;
	}
}
