import { CompanyError } from '../company-error.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { FinderType } from '../finder/finder-type.js';
import { ProcessXmlError, type ProcessXmlResult } from '../process-xml/process-xml.js';
import { element } from '../soap/envelope.js';
import { ErrorCode } from '../soap/error-codes.js';
import { ClassicServiceFaultError } from '../soap/errors.js';
import type { Twinfield } from '../twinfield.js';
import { type Office, officeFromXml } from './office.js';
import { OfficeNotFoundError } from './office-not-found-error.js';
import { type OfficeSummary, officeSummaryFromFinderRow } from './office-summary.js';

/**
 * The offices (companies, administrations) the user has access to. Read-only: offices cannot be created or
 * changed with the API.
 *
 * ```ts
 * for (const summary of await twinfield.offices.list()) console.log(summary.code, summary.name);
 *
 * const holdings = await twinfield.offices.search('*Holding*').inName().withoutTaxGroup().toArray();
 *
 * const office = await twinfield.offices.get('1000');
 * const company = twinfield.company(office); // a client for that office
 * ```
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/offices
 */
export class OfficeResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** All offices the user has access to, over all Finder pages. */
	list(signal?: AbortSignal): Promise<OfficeSummary[]> {
		return this.search().toArray(signal);
	}

	/**
	 * Offices matching a pattern (`*` and `?` wildcards) in code or name. Narrow it with `inCode()` or `inName()`,
	 * or only the offices that can join a fiscal unity: `search().withoutTaxGroup()`. Works without company.
	 */
	search(pattern = '*'): CodeNameSearch<OfficeSummary> {
		// With includeid the columns are always the same: code, name, ID, country, VAT period, quarter.
		const query = this.#twinfield.finder(FinderType.Offices).pattern(pattern).option('includeid', '1');

		return CodeNameSearch.forOrganisation(query, officeSummaryFromFinderRow);
	}

	/**
	 * The office with all its settings.
	 *
	 * Twinfield only reads an office with a company in the request. Without company, the client uses the office
	 * itself, so `get()` also works on a client without company.
	 *
	 * @throws OfficeNotFoundError When there is no office with this code, or the user has no access to it.
	 */
	async get(code: string, signal?: AbortSignal): Promise<Office> {
		const request = element('read', element('type', 'office'), element('code', code));
		const client = this.#twinfield.companyCode === undefined ? this.#twinfield.company(code) : this.#twinfield;
		let result: ProcessXmlResult;

		try {
			result = await client.processXml(request, signal);
		} catch (error) {
			if (error instanceof ProcessXmlError) {
				throw OfficeNotFoundError.fromProcessXml(error, code) ?? error;
			}

			// With an unknown office as company, Twinfield refuses the request itself: 359, no company.
			if (
				error instanceof ClassicServiceFaultError &&
				error.errorCode === ErrorCode.CompanyIdMissing &&
				client !== this.#twinfield
			) {
				throw new OfficeNotFoundError(code, error.errorMessage, { cause: error });
			}

			throw error;
		}

		return officeFromXml(result.reader(), await this.#twinfield.organisation(signal));
	}

	/** The office, or `undefined` when there is no office with this code. */
	async find(code: string, signal?: AbortSignal): Promise<Office | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof OfficeNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * The office of the client: `twinfield.company('1000').offices.current()`.
	 *
	 * @throws CompanyError When the client has no company.
	 */
	async current(signal?: AbortSignal): Promise<Office> {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			return Promise.reject(new CompanyError("The client has no company: use company('1000') first, or get('1000')."));
		}

		return this.get(code, signal);
	}
}
