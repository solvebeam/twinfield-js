import { CompanyError } from '../company-error.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { ProcessXmlError } from '../process-xml/process-xml.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	type DimensionType,
	type DimensionTypeChanges,
	type DimensionTypeCode,
	type DimensionTypeSummary,
	dimensionTypeFromXml,
	dimensionTypeXml,
} from './dimension-type.js';
import { DimensionTypeNotFoundError } from './dimension-type-not-found-error.js';

/**
 * Dimension types of the company (BAS, PNL, DEB, CRD, KPL, AST, PRJ, ACT) and their settings: name, code mask,
 * levels and address labels.
 *
 * ```ts
 * const types = twinfield.company('1000').dimensionTypes;
 *
 * for await (const summary of types.search()) console.log(summary.code, summary.name);
 *
 * const customers = await types.get('DEB');
 * matchesCodeMask(customers.mask, '1010'); // whether a new customer code is allowed
 *
 * await types.update('DEB', { addressLabels: { field6: 'IBAN' } });
 *
 * // Types per financial level, and the type(s) of a dimension code
 * await types.search().financialLevel(2).toArray(); // CRD, DEB, KPL
 * await types.search().ofDimension('1000').toArray(); // e.g. BAS and DEB
 * ```
 *
 * Twinfield has a fixed set of dimension types: they can be read and changed, not created or deleted. Twinfield
 * refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/dimension-types/
 */
export class DimensionTypeResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/**
	 * Dimension types by code and name, e.g. `search().financialLevel(2).get()`. `*` matches anything, `?` one
	 * character. Finder type `DMT`.
	 */
	search(pattern = '*'): CodeNameSearch<DimensionTypeSummary> {
		const query = this.#twinfield.finder(FinderType.DimensionTypes).pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('dimension type'));
	}

	/** Whether the company has a dimension type with exactly this code (one Finder request). */
	async exists(code: DimensionTypeCode, signal?: AbortSignal): Promise<boolean> {
		const page = await this.search(code).inCode().get(signal);

		return page.items.some((summary) => summary.code === code);
	}

	/**
	 * The dimension type with its settings, in one request.
	 *
	 * Twinfield has no `<read>` for dimension types: a `<dimensiontype>` with only office and code reads it, and an
	 * unknown code is refused, so a read never creates or changes anything.
	 *
	 * @throws DimensionTypeNotFoundError When there is no dimension type with this code.
	 */
	async get(code: DimensionTypeCode, signal?: AbortSignal): Promise<DimensionType> {
		const request = element('dimensiontype', element('office', this.#companyCode()), element('code', code));

		return dimensionTypeFromXml(await this.#send(request, code, signal), await this.#twinfield.organisation(signal));
	}

	/** The dimension type, or `undefined` when there is no dimension type with this code. */
	async find(code: DimensionTypeCode, signal?: AbortSignal): Promise<DimensionType | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof DimensionTypeNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Changes the name, mask or address labels. Reads first: a value you leave out keeps its current value.
	 *
	 * @throws DimensionTypeNotFoundError When there is no dimension type with this code.
	 * @throws ProcessXmlError When Twinfield refuses the changes, e.g. a mask that existing codes do not match.
	 */
	async update(code: DimensionTypeCode, changes: DimensionTypeChanges, signal?: AbortSignal): Promise<DimensionType> {
		const current = await this.get(code, signal);
		const request = dimensionTypeXml(current, changes, this.#companyCode());

		return dimensionTypeFromXml(await this.#send(request, code, signal), await this.#twinfield.organisation(signal));
	}

	async #send(request: XmlFragment, code: string, signal?: AbortSignal): Promise<XmlReader> {
		try {
			return (await this.#twinfield.processXml(request, signal)).reader();
		} catch (error) {
			if (error instanceof ProcessXmlError) {
				throw DimensionTypeNotFoundError.fromProcessXml(error, code) ?? error;
			}

			throw error;
		}
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Dimension types belong to a company: use company('1000') first.");
		}

		return code;
	}
}
