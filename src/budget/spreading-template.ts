import { toMoment } from '../dates.js';
import { toGuid } from '../guid.js';
import type { CompanyReference } from '../organisation.js';
import type { JsonReader } from '../rest/json-reader.js';
import { idFromLocation } from '../rest/rest-client.js';
import { RestSearch } from '../rest/rest-search.js';
import type { Twinfield } from '../twinfield.js';

/**
 * The weight of a period in a spreading template: an amount is spread over the periods in proportion to their
 * weights, e.g. weights 1, 1, 2 give 25%, 25% and 50%.
 */
export interface PeriodWeight {
	/** The period number, e.g. `1`. */
	readonly period: number;
	readonly weight: number;
}

/** A spreading template: how `budgets.spread()` divides a yearly amount over the periods. */
export interface SpreadingTemplate {
	readonly company: CompanyReference;
	/** The GUID of the template. */
	readonly id: string;
	readonly code: string;
	readonly name: string;
	/** Empty when searched without `withDistribution()`. */
	readonly distribution: readonly PeriodWeight[];
	readonly lastModifiedAt: string;
}

const PATH = '/organisations/{organisationId}/companies/{companyId}/budgeting/spreadingtemplates';

/** Searches the spreading templates; created by `spreadingTemplates.search()`. */
export class SpreadingTemplateSearch extends RestSearch<SpreadingTemplate> {
	pattern(pattern: string): this {
		return this.with('searchPattern', pattern);
	}

	modifiedSince(since: Date | string): this {
		return this.with('modifiedSince', toMoment(since, 'Modified since'));
	}

	/** Also read the weights of the periods. */
	withDistribution(): this {
		return this.with('includeDistributionData', true);
	}

	orderBy(field: string, ascending = true): this {
		return this.sort(field, ascending);
	}
}

/**
 * The spreading templates of the company (REST API): how a yearly budget amount is divided over the periods.
 * Scope `readBudgetScenarios`, and `writeBudgetScenarios` to change them.
 *
 * ```ts
 * const templates = twinfield.company('1000').spreadingTemplates;
 *
 * const weights = await templates.defaultDistribution(); // every period weight 1
 * const season = await templates.create('SEASON', 'Season', [{ period: 1, weight: 2 }, { period: 2, weight: 1 }]);
 * ```
 *
 * @see https://api.accounting.twinfield.com/Api/swagger/ui/index#!/Budgeting32Spreading32Templates
 */
export class SpreadingTemplateResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	search(pattern = '*'): SpreadingTemplateSearch {
		const search = new SpreadingTemplateSearch(this.#twinfield, PATH, spreadingTemplateFromJson);

		return pattern === '*' ? search : search.pattern(pattern);
	}

	/** @throws NotFoundError When the company has no template with this GUID. */
	async get(id: string, signal?: AbortSignal): Promise<SpreadingTemplate> {
		const response = await this.#twinfield.rest('GET', `${PATH}/${toGuid(id)}`, { signal });

		return spreadingTemplateFromJson(response.json(), await this.#twinfield.companyReference(signal));
	}

	/** Creates a template, then reads it. */
	async create(
		code: string,
		name: string,
		distribution: readonly PeriodWeight[],
		signal?: AbortSignal,
	): Promise<SpreadingTemplate> {
		if (code === '' || name === '') {
			throw new TypeError('Spreading template code and name must not be empty.');
		}

		const response = await this.#twinfield.rest('POST', PATH, {
			body: { code, name, distribution: weights(distribution) },
			signal,
		});

		return this.get(idFromLocation(response, 'spreading template'), signal);
	}

	/** Changes the name and weights; the code cannot change. */
	async update(
		id: string,
		name: string,
		distribution: readonly PeriodWeight[],
		signal?: AbortSignal,
	): Promise<SpreadingTemplate> {
		if (name === '') {
			throw new TypeError('Spreading template name must not be empty.');
		}

		await this.#twinfield.rest('PUT', `${PATH}/${toGuid(id)}`, {
			body: { name, distribution: weights(distribution) },
			signal,
		});

		return this.get(id, signal);
	}

	async delete(id: string, signal?: AbortSignal): Promise<void> {
		await this.#twinfield.rest('DELETE', `${PATH}/${toGuid(id)}`, { signal });
	}

	/** The weights a new template starts with: weight 1 for every period of the company. */
	async defaultDistribution(signal?: AbortSignal): Promise<PeriodWeight[]> {
		const response = await this.#twinfield.rest('GET', `${PATH}/defaultdistribution`, { signal });

		return response.json().list('items').map(weightFromJson);
	}
}

function spreadingTemplateFromJson(json: JsonReader, company: CompanyReference): SpreadingTemplate {
	return {
		company,
		id: json.uuid('id'),
		code: json.string('code'),
		name: json.string('name'),
		distribution: json.list('distribution').map(weightFromJson),
		lastModifiedAt: json.timestamp('lastModifiedAt'),
	};
}

function weightFromJson(json: JsonReader): PeriodWeight {
	return { period: json.int('period'), weight: json.int('weight') };
}

function weights(distribution: readonly PeriodWeight[]): { period: number; weight: number }[] {
	if (distribution.length === 0) {
		throw new TypeError('A spreading template needs the weights of the periods.');
	}

	return distribution.map(({ period, weight }) => {
		if (!Number.isSafeInteger(period) || !Number.isSafeInteger(weight) || period < 0 || weight < 0) {
			throw new TypeError('Period and weight must be whole numbers, 0 or more.');
		}

		return { period, weight };
	});
}
