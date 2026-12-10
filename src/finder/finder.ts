import { CompanyError } from '../company-error.js';
import { UnexpectedResponseError } from '../errors.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import { arrayOfString, element, type XmlFragment } from '../soap/envelope.js';
import { child, children, text, type XmlValue } from '../soap/xml.js';
import type { Twinfield } from '../twinfield.js';
import { FinderError, type FinderMessage, type FinderMessageType } from './finder-error.js';
import type { FinderType } from './finder-type.js';

export interface FinderResult {
	totalRows: number;
	/** Column names, in the user's language: read values by position, not by name. */
	columns: string[];
	rows: string[][];
	/** Messages of type `Warning` or `Informational`; empty when there are none. Errors throw a {@link FinderError}. */
	messages: FinderMessage[];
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
 *
 * ```ts
 * const page = await twinfield.company('1000').finder(FinderType.Dimensions)
 *   .pattern('13*')
 *   .option('dimtype', 'DEB')
 *   .limit(10)
 *   .get();
 * ```
 */
export class FinderQuery {
	readonly #twinfield: Twinfield;
	readonly #state: FinderQueryState;

	constructor(twinfield: Twinfield, type: FinderType, state: Partial<Omit<FinderQueryState, 'type'>> = {}) {
		this.#twinfield = twinfield;
		this.#state = { pattern: '*', field: 0, offset: 0, limit: 100, options: {}, ...state, type };
	}

	get type(): FinderType {
		return this.#state.type;
	}

	/** `*` matches anything, `?` one character. Default `*`. */
	pattern(pattern: string): FinderQuery {
		return this.#with({ pattern });
	}

	/** The field to search in: 0 is code and name (the default); other values depend on the type. */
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

	/**
	 * Search in this company (Finder option `company`) instead of the company of the client.
	 *
	 * @throws TypeError When the code is empty.
	 */
	company(code: string): FinderQuery {
		if (code === '') {
			throw new TypeError('Company code must not be empty.');
		}

		return this.option('company', code);
	}

	/**
	 * Search in all companies the user has access to (Finder option `company=*`). The rows then end with two extra
	 * columns: the company code and the company ID. Twinfield documents this for `BNK`, `CUR`, `DIM`, `PAY`, `TRS`,
	 * `VAT`, `VATN` and `VGM`; live, `DMT` supports it too. Other types ignore it.
	 */
	allCompanies(): FinderQuery {
		return this.option('company', '*');
	}

	/** Whether the query searches in all companies (`company=*`). */
	get isAllCompanies(): boolean {
		return (this.#state.options.company ?? this.#state.options.office) === '*';
	}

	/** The search field, see {@link field}. */
	get searchField(): number {
		return this.#state.field;
	}

	/**
	 * An extra Finder option, e.g. `option('dimtype', 'DEB')`. Setting a name again replaces it.
	 *
	 * @throws TypeError For `company` together with the deprecated `office`; Twinfield refuses them together.
	 */
	option(name: string, value: string): FinderQuery {
		const other = name === 'company' ? 'office' : name === 'office' ? 'company' : undefined;

		if (other !== undefined && other in this.#state.options) {
			throw new TypeError(`Finder options company and office cannot be used together; ${other} is already set.`);
		}

		return this.#with({ options: { ...this.#state.options, [name]: value } });
	}

	/** The organisation of the access token, e.g. to map rows. */
	organisation(signal?: AbortSignal): Promise<Organisation> {
		return this.#twinfield.organisation(signal);
	}

	/**
	 * The company the Finder searches in: the `company` option (or the deprecated `office` option) when set,
	 * otherwise the company of the client.
	 *
	 * @throws CompanyError When there is neither, or when the query searches in all companies.
	 */
	async companyReference(signal?: AbortSignal): Promise<CompanyReference> {
		if (this.isAllCompanies) {
			throw new CompanyError(
				`Finder search ${this.#state.type} is in all companies (company=*): each row has its own company.`,
			);
		}

		const code = this.#state.options.company ?? this.#state.options.office ?? this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError(
				`Finder search ${this.#state.type} needs a company: use company() first, or the company option.`,
			);
		}

		return { organisation: await this.organisation(signal), code };
	}

	/**
	 * One page of results.
	 *
	 * @throws FinderError When Twinfield refuses the search, e.g. an option the type does not support.
	 */
	async get(signal?: AbortSignal): Promise<FinderResult> {
		const payload = await this.#twinfield.call('finder', SEARCH_ACTION, this.toSearch(), signal);

		if (payload.name !== 'SearchResponse') {
			throw new UnexpectedResponseError(`Expected <SearchResponse>, got <${payload.name}>.`);
		}

		const messages = finderMessages(payload.value);
		const errors = messages.filter((message) => message.type === 'Error');

		if (errors.length > 0) {
			throw new FinderError(this.#state.type, errors);
		}

		return finderResult(payload.value, messages);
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

		return new FinderQuery(this.#twinfield, type, state);
	}
}

function finderResult(response: XmlValue, messages: FinderMessage[]): FinderResult {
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
		messages,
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
