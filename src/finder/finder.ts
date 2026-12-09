import type { Session } from '../auth/access-token-provider.js';
import { UnexpectedResponseError } from '../errors.js';
import type { Organisation } from '../organisation.js';
import { arrayOfString, element, type XmlFragment } from '../soap/envelope.js';
import type { SoapPayload } from '../soap/soap-client.js';
import { child, children, text, type XmlValue } from '../soap/xml.js';
import { FinderError, type FinderMessage, type FinderMessageType } from './finder-error.js';
import type { FinderType } from './finder-type.js';

/** What a Finder query needs from the client: SOAP calls and the session (for the organisation). */
export interface FinderTransport {
	call(service: string, action: string, body: XmlFragment, signal?: AbortSignal): Promise<SoapPayload>;
	session(signal?: AbortSignal): Promise<Session>;
}

export interface FinderResult {
	totalRows: number;
	/** Column names, in the user's language: read values by position, not by name. */
	columns: string[];
	rows: string[][];
}

interface FinderQueryState {
	readonly type: FinderType;
	readonly pattern: string;
	readonly field: number;
	readonly offset: number;
	readonly limit: number;
	readonly options: Readonly<Record<string, string>>;
}

const SEARCH_ACTION = 'http://www.twinfield.com/Search';

/**
 * A search with the Finder web service (`finder.asmx`). Immutable: every method returns a new query.
 * `offset` is 0-based; Twinfield's `firstRow` is `offset + 1`.
 */
export class FinderQuery {
	readonly #transport: FinderTransport;
	readonly #state: FinderQueryState;

	constructor(transport: FinderTransport, type: FinderType, state: Partial<Omit<FinderQueryState, 'type'>> = {}) {
		this.#transport = transport;
		this.#state = { pattern: '*', field: 0, offset: 0, limit: 100, options: {}, ...state, type };
	}

	get type(): FinderType {
		return this.#state.type;
	}

	pattern(pattern: string): FinderQuery {
		return this.#with({ pattern });
	}

	field(field: number): FinderQuery {
		return this.#with({ field });
	}

	limit(limit: number): FinderQuery {
		if (!Number.isInteger(limit) || limit < 1) {
			throw new RangeError('Limit must be at least 1.');
		}

		return this.#with({ limit });
	}

	offset(offset: number): FinderQuery {
		if (!Number.isInteger(offset) || offset < 0) {
			throw new RangeError('Offset must be 0 or more.');
		}

		return this.#with({ offset });
	}

	option(name: string, value: string): FinderQuery {
		const other = name === 'company' ? 'office' : name === 'office' ? 'company' : undefined;

		if (other !== undefined && other in this.#state.options) {
			throw new TypeError(`Finder options company and office cannot be used together; ${other} is already set.`);
		}

		return this.#with({ options: { ...this.#state.options, [name]: value } });
	}

	/** The organisation of the session, e.g. to map rows. */
	async organisation(signal?: AbortSignal): Promise<Organisation> {
		return (await this.#transport.session(signal)).organisation;
	}

	/** One page of results. */
	async get(signal?: AbortSignal): Promise<FinderResult> {
		const payload = await this.#transport.call('finder', SEARCH_ACTION, this.toSearch(), signal);

		if (payload.name !== 'SearchResponse') {
			throw new UnexpectedResponseError(`Expected <SearchResponse>, got <${payload.name}>.`);
		}

		const errors = finderMessages(payload.value).filter((message) => message.type === 'Error');

		if (errors.length > 0) {
			throw new FinderError(this.#state.type, errors);
		}

		return finderResult(payload.value);
	}

	/** All rows from the offset on, page by page. */
	async *all(signal?: AbortSignal): AsyncGenerator<string[], void, undefined> {
		let query: FinderQuery = this;
		let page: FinderResult;

		do {
			page = await query.get(signal);
			yield* page.rows;
			// Advance by the rows received, so a short page never skips rows.
			query = query.offset(query.#state.offset + page.rows.length);
		} while (page.rows.length > 0 && query.#state.offset < page.totalRows);
	}

	/** The `<Search>` body element. */
	toSearch(): XmlFragment {
		const { type, pattern, field, offset, limit, options } = this.#state;
		const entries = Object.entries(options);

		return element(
			'Search',
			element('type', type),
			element('pattern', pattern),
			element('field', field),
			element('firstRow', offset + 1),
			element('maxRows', limit),
			entries.length > 0 ? element('options', ...entries.map(([name, value]) => arrayOfString([name, value]))) : null,
		);
	}

	#with(changes: Partial<FinderQueryState>): FinderQuery {
		const { type, ...state } = { ...this.#state, ...changes };

		return new FinderQuery(this.#transport, type, state);
	}
}

function finderResult(response: XmlValue): FinderResult {
	const data = child(response, 'data');

	if (data === undefined) {
		throw new UnexpectedResponseError('Finder response has no <data> element.');
	}

	const totalRows = text(child(data, 'TotalRows'));

	if (!/^\d+$/.test(totalRows)) {
		throw new UnexpectedResponseError(`Finder response has no valid <TotalRows>: "${totalRows}".`);
	}

	// Empty arrays (<Columns>, <Items>) can be left out of the XML.
	return {
		totalRows: Number(totalRows),
		columns: children(child(data, 'Columns'), 'string').map((value) => text(value)),
		rows: children(child(data, 'Items'), 'ArrayOfString').map((row) =>
			children(row, 'string').map((value) => text(value)),
		),
	};
}

const MESSAGE_TYPES: readonly string[] = ['Error', 'Warning', 'Informational'];

function finderMessages(response: XmlValue): FinderMessage[] {
	return children(child(response, 'SearchResult'), 'MessageOfErrorCodes').map((message) => {
		const type = text(child(message, 'Type'));

		if (!MESSAGE_TYPES.includes(type)) {
			throw new UnexpectedResponseError(`Finder message has an unknown type: "${type}".`);
		}

		return {
			type: type as FinderMessageType,
			code: text(child(message, 'Code')),
			text: text(child(message, 'Text')),
			parameters: children(child(message, 'Parameters'), 'string').map((value) => text(value)),
		};
	});
}
