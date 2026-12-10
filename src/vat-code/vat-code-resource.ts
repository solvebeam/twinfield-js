import { CompanyError } from '../company-error.js';
import type { DeleteResult } from '../dimension/dimension.js';
import { UnexpectedResponseError } from '../errors.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { toGuid } from '../guid.js';
import { ProcessXmlError } from '../process-xml/process-xml.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	mergeVatCode,
	type VatCode,
	type VatCodeChanges,
	type VatCodeInput,
	type VatCodeSummary,
	vatCodeFromXml,
	vatCodeXml,
} from './vat-code.js';
import { type VatCodeDetails, VatCodeDetailsSearch, vatCodeDetailsFromJson } from './vat-code-details.js';
import { VatCodeAlreadyExistsError, VatCodeNotFoundError } from './vat-code-errors.js';

const REST_PATH = '/organisations/{organisationId}/companies/{companyId}/vat/vatcodes';

const STATUSES = ['active', 'deleted', 'hide'] as const;

/**
 * VAT codes of the company, with their percentages over time and the accounts the VAT is posted on.
 *
 * ```ts
 * const vatCodes = twinfield.company('1000').vatCodes;
 *
 * for await (const summary of vatCodes.search().vatType('sales')) console.log(summary.code, summary.name);
 *
 * const vh = await vatCodes.get('VH');
 * vatOn(vh, '100.00', '2026-03-15'); // '21.00'
 *
 * // A new rate from 1 January, with the accounts of the current one:
 * await vatCodes.save(withNewVatPercentage(vatCodeInput(vh), { from: '2027-01-01', percentage: '22' }));
 * await vatCodes.delete('VH'); // 'deleted', or 'hidden' when it is in use
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/vat/
 */
export class VatCodeResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** VAT codes by code and name, e.g. `search('V*').vatType('sales').get()`. Finder type `VAT`. */
	search(pattern = '*'): CodeNameSearch<VatCodeSummary> {
		const query = this.#twinfield.finder(FinderType.VatCodes).pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('VAT code'));
	}

	/** @throws VatCodeNotFoundError When there is no VAT code with this code. */
	async get(code: string, signal?: AbortSignal): Promise<VatCode> {
		const company = this.#companyCode();
		const request = element('read', element('office', company), element('type', 'vat'), element('code', code));
		const vat = await this.#send(request, code, signal);

		return vatCodeFromXml(vat, { organisation: await this.#twinfield.organisation(signal), code: company });
	}

	/** The VAT code, or `undefined` when there is no VAT code with this code. */
	async find(code: string, signal?: AbortSignal): Promise<VatCode | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof VatCodeNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates a VAT code. Reads first, so an existing one is never overwritten.
	 *
	 * @throws VatCodeAlreadyExistsError When the code is already in use.
	 */
	async create(vatCode: VatCodeInput, signal?: AbortSignal): Promise<VatCode> {
		vatCodeXml(vatCode, this.#companyCode());

		if ((await this.find(vatCode.code, signal)) !== undefined) {
			throw new VatCodeAlreadyExistsError(vatCode.code);
		}

		return this.save(vatCode, signal);
	}

	/**
	 * Changes a VAT code. Reads first: a value you leave out keeps its current value.
	 *
	 * @throws VatCodeNotFoundError When there is no VAT code with this code.
	 */
	async update(code: string, changes: VatCodeChanges, signal?: AbortSignal): Promise<VatCode> {
		return this.save(mergeVatCode(await this.get(code, signal), changes), signal);
	}

	/**
	 * Creates the VAT code, or replaces it when the code exists (no existence check). Reads it back afterwards: the
	 * save response lacks the uid, the status and the names of the accounts, so two requests.
	 */
	async save(vatCode: VatCodeInput, signal?: AbortSignal): Promise<VatCode> {
		await this.#send(vatCodeXml(vatCode, this.#companyCode()), vatCode.code, signal);

		return this.get(vatCode.code, signal);
	}

	/**
	 * Deletes the VAT code. When it is in use, Twinfield hides it instead.
	 *
	 * @throws VatCodeNotFoundError When there is no VAT code with this code.
	 */
	async delete(code: string, signal?: AbortSignal): Promise<DeleteResult> {
		const status = await this.#changeStatus(code, 'deleted', signal);

		if (status === 'active') {
			throw new UnexpectedResponseError(`VAT code ${code} is still active after deleting it.`);
		}

		return status === 'hide' ? 'hidden' : 'deleted';
	}

	/**
	 * Makes a deleted or hidden VAT code active again.
	 *
	 * @throws VatCodeNotFoundError When there is no VAT code with this code.
	 */
	async activate(code: string, signal?: AbortSignal): Promise<void> {
		await this.#changeStatus(code, 'active', signal);
	}

	/**
	 * VAT codes of the REST API, with GUIDs, translations and invoice texts, e.g.
	 * `searchDetails('V*').type('sales').orderByCode().get()`. At most 250 per page.
	 */
	searchDetails(pattern = '*'): VatCodeDetailsSearch {
		const search = new VatCodeDetailsSearch(this.#twinfield, REST_PATH, vatCodeDetailsFromJson);

		return pattern === '*' ? search : search.pattern(pattern);
	}

	/**
	 * A VAT code of the REST API by its GUID, e.g. the `uid` of `get()`.
	 *
	 * @throws NotFoundError When the company has no VAT code with this GUID.
	 */
	async getDetails(id: string, signal?: AbortSignal): Promise<VatCodeDetails> {
		const path = `${REST_PATH}/${toGuid(id, 'VAT code ID')}`;
		const response = await this.#twinfield.rest('GET', path, { signal });

		return vatCodeDetailsFromJson(response.json(), await this.#twinfield.companyReference(signal));
	}

	async #changeStatus(
		code: string,
		status: 'active' | 'deleted',
		signal?: AbortSignal,
	): Promise<(typeof STATUSES)[number]> {
		const request = elementWithAttributes(
			'vat',
			{ status },
			element('office', this.#companyCode()),
			element('code', code),
		);

		return (await this.#send(request, code, signal)).enumAttribute('status', STATUSES);
	}

	async #send(request: XmlFragment, code: string, signal?: AbortSignal): Promise<XmlReader> {
		try {
			return (await this.#twinfield.processXml(request, signal)).reader();
		} catch (error) {
			if (error instanceof ProcessXmlError) {
				throw VatCodeNotFoundError.fromProcessXml(error, code) ?? error;
			}

			throw error;
		}
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("VAT codes belong to a company: use company('1000') first.");
		}

		return code;
	}
}
