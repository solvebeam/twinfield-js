import type { CompanyReference } from '../organisation.js';
import type { Twinfield } from '../twinfield.js';
import type { JsonReader } from './json-reader.js';

/** A query parameter: a list repeats the parameter; `undefined` and `null` leave it out. */
export type RestQueryValue = string | number | boolean | null | undefined | readonly (string | number | boolean)[];

/** One page of a list of the REST API. */
export interface RestPage<T> {
	readonly items: T[];
	/** The items of the company without the filters, e.g. all budgets. */
	readonly total: number;
	/** The items that match the filters, over all pages. */
	readonly filteredTotal: number;
	/** The position of the first item of this page in all matches, from 0. */
	readonly offset: number;
	/** Whether there are matches after this page. */
	readonly hasMore: boolean;
}

/** Maps one item of a REST list. */
export type RestItemMapper<T> = (item: JsonReader, company: CompanyReference) => T;

/** The page size of `all()`. The maximum differs per endpoint, e.g. 250 for VAT codes and 10000 for budgets. */
const PAGE_SIZE = 250;

/**
 * An immutable search on a list of the REST API, paged with `offset` and `limit`. Resources create the subclasses,
 * which add the filters of their endpoint.
 *
 * ```ts
 * const page = await twinfield.company('1000').budgets.list('20*').limit(100).get();
 * for await (const budget of twinfield.company('1000').budgets.list()) console.log(budget.code);
 * ```
 *
 * The REST API answers with `{"items": […], "total": …, "filteredTotal": …}`; without a limit it gives 50 items.
 */
export class RestSearch<T> {
	protected readonly twinfield: Twinfield;
	protected readonly path: string;
	protected readonly map: RestItemMapper<T>;
	protected readonly parameters: Readonly<Record<string, RestQueryValue>>;

	constructor(
		twinfield: Twinfield,
		path: string,
		map: RestItemMapper<T>,
		parameters: Readonly<Record<string, RestQueryValue>> = {},
	) {
		this.twinfield = twinfield;
		this.path = path;
		this.map = map;
		this.parameters = parameters;
	}

	/** Skip the first matches, e.g. `offset(100)` for the third page of 50. */
	offset(offset: number): this {
		if (!Number.isSafeInteger(offset) || offset < 0) {
			throw new TypeError(`Offset must be 0 or more, ${offset} given.`);
		}

		return this.with('offset', offset);
	}

	/** Items per page; Twinfield gives 50 without a limit and refuses more than its maximum with a `ValidationError`. */
	limit(limit: number): this {
		if (!Number.isSafeInteger(limit) || limit < 1) {
			throw new TypeError(`Limit must be 1 or more, ${limit} given.`);
		}

		return this.with('limit', limit);
	}

	/** One page. */
	async get(signal?: AbortSignal): Promise<RestPage<T>> {
		const json = (await this.twinfield.rest('GET', this.path, { query: this.parameters, signal })).json();
		const company = await this.twinfield.companyReference(signal);
		const items = json.list('items').map((item) => this.map(item, company));
		const offset = typeof this.parameters.offset === 'number' ? this.parameters.offset : 0;
		const filteredTotal = json.int('filteredTotal');

		return {
			items,
			total: json.int('total'),
			filteredTotal,
			offset,
			hasMore: offset + items.length < filteredTotal,
		};
	}

	/** All matches over all pages, from the offset; the next page is fetched when you get there. */
	async *all(signal?: AbortSignal): AsyncGenerator<T, void, undefined> {
		const limit = this.parameters.limit;
		let search = this.limit(typeof limit === 'number' ? limit : PAGE_SIZE);
		let page: RestPage<T>;

		do {
			page = await search.get(signal);
			yield* page.items;
			search = search.offset(page.offset + page.items.length);
		} while (page.hasMore && page.items.length > 0);
	}

	async toArray(signal?: AbortSignal): Promise<T[]> {
		const items: T[] = [];

		for await (const item of this.all(signal)) {
			items.push(item);
		}

		return items;
	}

	[Symbol.asyncIterator](): AsyncIterator<T> {
		return this.all();
	}

	/** The search with one more query parameter; `undefined` or `null` removes it. */
	protected with(name: string, value: RestQueryValue): this {
		const parameters = { ...this.parameters, [name]: value };

		if (value === undefined || value === null) {
			delete parameters[name];
		}

		const Search = this.constructor as new (
			twinfield: Twinfield,
			path: string,
			map: RestItemMapper<T>,
			parameters: Readonly<Record<string, RestQueryValue>>,
		) => this;

		return new Search(this.twinfield, this.path, this.map, parameters);
	}

	/** Sort by a field of the endpoint, ascending (`asc=true`) or descending. */
	protected sort(field: string, ascending: boolean): this {
		return this.with('orderBy', field).with('asc', ascending);
	}
}
