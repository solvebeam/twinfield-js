import type { ArticleVat } from '../article/article.js';
import { UnexpectedResponseError } from '../errors.js';
import type { CompanyReference, Organisation } from '../organisation.js';
import type { RateType } from '../rate/rate.js';
import type { VatCodeType } from '../vat-code/vat-code-reference.js';
import type { FinderQuery } from './finder.js';
import { FinderType } from './finder-type.js';

/** Maps a Finder row (by position) to an object; throws `UnexpectedResponseError` for a malformed row. */
export type RowMapper<T, TContext> = (row: string[], index: number, context: TContext) => T;

export interface CodeNameSearchResult<T> {
	/** Matches over all pages. */
	totalRows: number;
	/** The results on this page. */
	items: T[];
}

/** Gives the row mapper for a query, with the context (organisation or company) it needs. */
type MapperFactory<T> = (query: FinderQuery, signal?: AbortSignal) => Promise<(row: string[], index: number) => T>;

/** Finder types that can search in all companies (`company=*`). */
const ALL_COMPANIES_TYPES: readonly FinderType[] = [
	FinderType.CashbooksAndBanks,
	FinderType.Currencies,
	FinderType.DimensionTypes,
	FinderType.Dimensions,
	FinderType.PaymentTypes,
	FinderType.TransactionTypes,
	FinderType.VatCodes,
	FinderType.VatGroupCountries,
	FinderType.VatNumbers,
];

/**
 * A Finder search of things with a code and a name (offices, dimensions, …), mapped to objects. Immutable: every
 * method returns a new search, so a base search can be reused. Async iterable:
 *
 * ```ts
 * for await (const office of twinfield.offices.search('10*')) { … }
 * const page = await twinfield.offices.search('*Holding*').inName().withoutTaxGroup().limit(10).get();
 * ```
 *
 * @see https://developers.twinfield.com/documentation/api/miscellaneous/finder/
 */
export class CodeNameSearch<T> implements AsyncIterable<T> {
	readonly #query: FinderQuery;
	readonly #mapper: MapperFactory<T>;

	private constructor(query: FinderQuery, mapper: MapperFactory<T>) {
		this.#query = query;
		this.#mapper = mapper;
	}

	/** A search for things of the organisation, such as offices and users. Rows get the organisation. */
	static forOrganisation<T>(query: FinderQuery, mapRow: RowMapper<T, Organisation>): CodeNameSearch<T> {
		return new CodeNameSearch(query, async (query, signal) => {
			const organisation = await query.organisation(signal);

			return (row, index) => mapRow(row, index, organisation);
		});
	}

	/**
	 * A search for things of a company, such as dimensions or VAT codes. Rows get the company the Finder searches
	 * in: the `company` option, or else the company of the client. In a search in all companies every row gets its
	 * own company.
	 */
	static forCompany<T>(query: FinderQuery, mapRow: RowMapper<T, CompanyReference>): CodeNameSearch<T> {
		return new CodeNameSearch(query, async (query, signal) => {
			if (!query.isAllCompanies) {
				const company = await query.companyReference(signal);

				return (row, index) => mapRow(row, index, company);
			}

			const organisation = await query.organisation(signal);

			return (row, index) => mapInCompany(row, index, organisation, mapRow);
		});
	}

	/** The underlying Finder query, for options this class has no method for. */
	get finderQuery(): FinderQuery {
		return this.#query;
	}

	/** `*` matches anything, `?` one character. Default `*`. */
	pattern(pattern: string): CodeNameSearch<T> {
		return this.#with(this.#query.pattern(pattern));
	}

	/** Match the pattern on code and name (the default). */
	inCodeAndName(): CodeNameSearch<T> {
		return this.#with(this.#query.field(0));
	}

	/** Match the pattern on the code only. */
	inCode(): CodeNameSearch<T> {
		return this.#with(this.#query.field(1));
	}

	/** Match the pattern on the name only. */
	inName(): CodeNameSearch<T> {
		return this.#with(this.#query.field(2));
	}

	/**
	 * Match the pattern on the bank account number. Customers and suppliers only; the rows then have the bank
	 * account as third column.
	 */
	inBankAccount(): CodeNameSearch<T> {
		return this.#with(this.#query.field(3));
	}

	/** Match the pattern on the address fields, e.g. `search('*Amsterdam*').inAddress()`. Customers and suppliers only. */
	inAddress(): CodeNameSearch<T> {
		return this.#with(this.#query.field(4));
	}

	/** Search in this company instead of the company of the client (Finder option `company`). */
	company(code: string): CodeNameSearch<T> {
		return this.#with(this.#query.company(code));
	}

	/**
	 * Search in all companies the user has access to (Finder option `company=*`); every result gets its own
	 * company. For dimensions, VAT codes, bank books, cash books, currencies and dimension types. Not together with
	 * `inBankAccount()`: Twinfield then fails with a server error.
	 *
	 * @throws TypeError For a Finder type that cannot search in all companies.
	 */
	inAllCompanies(): CodeNameSearch<T> {
		if (!ALL_COMPANIES_TYPES.includes(this.#query.type)) {
			throw new TypeError(`Finder type ${this.#query.type} cannot search in all companies.`);
		}

		return this.#with(this.#query.allCompanies());
	}

	/**
	 * Only items changed on or after this moment, in the local time of Twinfield like the dates the SDK reads:
	 * `modifiedSince('2026-01-01')` or `modifiedSince('2026-01-01T09:30:00')`.
	 *
	 * @throws TypeError For another format.
	 */
	modifiedSince(since: string): CodeNameSearch<T> {
		const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?$/.exec(since);

		if (match === null) {
			throw new TypeError(`Modified since must be yyyy-mm-dd or yyyy-mm-ddThh:mm:ss, "${since}" given.`);
		}

		const [, year, month, day, hour = '00', minute = '00', second = '00'] = match;

		return this.option('modifiedsince', `${year}${month}${day}${hour}${minute}${second}`);
	}

	/** Only dimensions in this dimension group; wildcards are allowed. Dimension searches only. */
	group(group: string): CodeNameSearch<T> {
		return this.option('group', group);
	}

	/**
	 * Also hidden items; the rows then have the status (`active` or `hidden`) as third column. Dimension searches
	 * only.
	 */
	includeHidden(): CodeNameSearch<T> {
		return this.option('includehidden', '1');
	}

	/** Only dimension groups with at least one dimension of this type, e.g. `DEB`. Dimension group searches only. */
	dimensionType(type: string): CodeNameSearch<T> {
		return this.option('dimtype', type);
	}

	/**
	 * Only dimension types of this financial level, 1–6: e.g. 1 for BAS and PNL, 2 for DEB, CRD and KPL. Dimension
	 * type searches only.
	 */
	financialLevel(level: number): CodeNameSearch<T> {
		if (!Number.isInteger(level) || level < 1 || level > 6) {
			throw new RangeError(`Financial level must be 1 to 6, ${level} given.`);
		}

		return this.option('finlevel', String(level));
	}

	/**
	 * Only the dimension types that have a dimension with this code, e.g. `1000` gives BAS and DEB when both have a
	 * dimension 1000. Dimension type searches only.
	 */
	ofDimension(code: string): CodeNameSearch<T> {
		return this.option('dim', code);
	}

	/**
	 * Only offices that are not in a fiscal unity (tax group), are no template and have no VAT declaration in
	 * progress. Office searches only.
	 */
	withoutTaxGroup(): CodeNameSearch<T> {
		return this.option('withouttaxgroup', '1');
	}

	/**
	 * Also users that the access rules hide, e.g. users without access to the companies of the logged in user
	 * (Finder option `accessrules=0`). Only for users with access to user management. User searches only.
	 */
	withoutAccessRules(): CodeNameSearch<T> {
		return this.option('accessrules', '0');
	}

	/**
	 * Users with access to at least one of the companies of the logged in user (Finder option `mutualoffices=1`).
	 * User searches only.
	 */
	withMutualCompanies(): CodeNameSearch<T> {
		return this.option('mutualoffices', '1');
	}

	/** Only purchase or sales VAT codes (Finder option `vattype`). VAT code searches only. */
	vatType(type: VatCodeType): CodeNameSearch<T> {
		return this.option('vattype', type);
	}

	/**
	 * Articles with prices including or excluding VAT (Finder option `vat`). With this option Twinfield also returns
	 * its special items (`-` free text, `0` one-off item and `T` projects). Article searches only.
	 */
	articleVat(vat: ArticleVat): CodeNameSearch<T> {
		return this.option('vat', vat);
	}

	/** Only rates for hours or for quantities (Finder option `ratetype`). Rate searches only. */
	rateType(type: RateType): CodeNameSearch<T> {
		return this.option('ratetype', type);
	}

	/** Any other Finder option of the type, e.g. `option('group', 'GRP1')`. */
	option(name: string, value: string): CodeNameSearch<T> {
		return this.#with(this.#query.option(name, value));
	}

	/** Results per page (default 100). */
	limit(limit: number): CodeNameSearch<T> {
		return this.#with(this.#query.limit(limit));
	}

	/** Number of results to skip (default 0). */
	offset(offset: number): CodeNameSearch<T> {
		return this.#with(this.#query.offset(offset));
	}

	/** One page. */
	async get(signal?: AbortSignal): Promise<CodeNameSearchResult<T>> {
		// The context first: a search without company fails before the request.
		const mapRow = await this.#rowMapper(signal);
		const page = await this.#query.get(signal);

		return { totalRows: page.totalRows, items: page.rows.map(mapRow) };
	}

	/** All items from the offset on, fetched page by page while you iterate. */
	async *all(signal?: AbortSignal): AsyncGenerator<T, void, undefined> {
		const mapRow = await this.#rowMapper(signal);
		let index = 0;

		for await (const row of this.#query.all(signal)) {
			yield mapRow(row, index++);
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

	#rowMapper(signal: AbortSignal | undefined): Promise<(row: string[], index: number) => T> {
		if (this.#query.isAllCompanies && this.#query.searchField === 3) {
			throw new TypeError(
				'Search in all companies cannot be combined with inBankAccount(): Twinfield fails with a server error.',
			);
		}

		return this.#mapper(this.#query, signal);
	}

	#with(query: FinderQuery): CodeNameSearch<T> {
		return new CodeNameSearch(query, this.#mapper);
	}
}

/** Maps a row of a search in all companies (`company=*`): every row ends with the company code and company ID. */
function mapInCompany<T>(
	row: string[],
	index: number,
	organisation: Organisation,
	mapRow: RowMapper<T, CompanyReference>,
): T {
	const code = row.at(-2);

	if (row.length < 4 || code === undefined || code === '') {
		throw new UnexpectedResponseError(
			`Finder row ${index} of a search in all companies has no company code: ${JSON.stringify(row)}.`,
		);
	}

	return mapRow(row.slice(0, -2), index, { organisation, code });
}
