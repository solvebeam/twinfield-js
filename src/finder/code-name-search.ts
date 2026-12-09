import type { Organisation } from '../organisation.js';
import type { FinderQuery } from './finder.js';

/** Maps a Finder row (by position) to an object; throws `UnexpectedResponseError` for a malformed row. */
export type RowMapper<T> = (row: string[], index: number, organisation: Organisation) => T;

export interface CodeNameSearchResult<T> {
	totalRows: number;
	items: T[];
}

/**
 * A Finder search of things with a code and a name (offices, dimensions, …), mapped to objects.
 * Immutable, and async iterable: `for await (const office of twinfield.offices.search('10*')) …`.
 */
export class CodeNameSearch<T> implements AsyncIterable<T> {
	readonly #query: FinderQuery;
	readonly #mapRow: RowMapper<T>;

	constructor(query: FinderQuery, mapRow: RowMapper<T>) {
		this.#query = query;
		this.#mapRow = mapRow;
	}

	/** The underlying Finder query, for options this class has no method for. */
	get finderQuery(): FinderQuery {
		return this.#query;
	}

	pattern(pattern: string): CodeNameSearch<T> {
		return this.#with(this.#query.pattern(pattern));
	}

	/** Search the pattern in code and name (the default). */
	inCodeAndName(): CodeNameSearch<T> {
		return this.#with(this.#query.field(0));
	}

	inCode(): CodeNameSearch<T> {
		return this.#with(this.#query.field(1));
	}

	inName(): CodeNameSearch<T> {
		return this.#with(this.#query.field(2));
	}

	option(name: string, value: string): CodeNameSearch<T> {
		return this.#with(this.#query.option(name, value));
	}

	limit(limit: number): CodeNameSearch<T> {
		return this.#with(this.#query.limit(limit));
	}

	offset(offset: number): CodeNameSearch<T> {
		return this.#with(this.#query.offset(offset));
	}

	/** One page. */
	async get(signal?: AbortSignal): Promise<CodeNameSearchResult<T>> {
		const organisation = await this.#query.organisation(signal);
		const page = await this.#query.get(signal);

		return {
			totalRows: page.totalRows,
			items: page.rows.map((row, index) => this.#mapRow(row, index, organisation)),
		};
	}

	/** All items from the offset on, page by page. */
	async *all(signal?: AbortSignal): AsyncGenerator<T, void, undefined> {
		const organisation = await this.#query.organisation(signal);
		let index = 0;

		for await (const row of this.#query.all(signal)) {
			yield this.#mapRow(row, index++, organisation);
		}
	}

	/** All items as an array. */
	async toArray(signal?: AbortSignal): Promise<T[]> {
		const items: T[] = [];

		for await (const item of this.all(signal)) {
			items.push(item);
		}

		return items;
	}

	/** The number of matches, with a request for a single row. */
	async count(signal?: AbortSignal): Promise<number> {
		return (await this.#query.limit(1).get(signal)).totalRows;
	}

	[Symbol.asyncIterator](): AsyncIterator<T> {
		return this.all();
	}

	#with(query: FinderQuery): CodeNameSearch<T> {
		return new CodeNameSearch(query, this.#mapRow);
	}
}
