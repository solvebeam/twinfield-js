import { CompanyError } from '../company-error.js';
import type { DeleteResult } from '../dimension/dimension.js';
import { UnexpectedResponseError } from '../errors.js';
import { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import { FinderType } from '../finder/finder-type.js';
import { ProcessXmlError } from '../process-xml/process-xml.js';
import type { XmlReader } from '../process-xml/xml-reader.js';
import { element, elementWithAttributes, type XmlFragment } from '../soap/envelope.js';
import type { Twinfield } from '../twinfield.js';
import {
	type AssetMethod,
	type AssetMethodChanges,
	type AssetMethodInput,
	type AssetMethodSummary,
	assetMethodFromXml,
	assetMethodXml,
	mergeAssetMethod,
} from './asset-method.js';
import { AssetMethodAlreadyExistsError, AssetMethodNotFoundError } from './asset-method-errors.js';

/**
 * Asset methods of the company: how fixed assets of the classic module are depreciated and on which accounts. The
 * new fixed assets module has classes and groups instead: `twinfield.fixedAssets.classes()`.
 *
 * ```ts
 * const assetMethods = twinfield.company('1000').classicAssetMethods;
 *
 * for await (const summary of assetMethods.search()) console.log(summary.code, summary.name);
 *
 * const method = await assetMethods.get('MACHINE');
 * await assetMethods.create({ code: 'LAPTOP', name: 'Laptops', calculation: { method: 'linear', periods: 36 } });
 * await assetMethods.update('MACHINE', { name: 'Machines', profitLossAccounts: { depreciation: '4730' } });
 * await assetMethods.delete('LAPTOP'); // 'deleted', or 'hidden' when fixed assets use it
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/asset-methods/
 */
const STATUSES = ['active', 'deleted', 'hide'] as const;

export class AssetMethodResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** Asset methods by code and name, e.g. `search('MACH*').limit(10).get()`. Finder type `ASM`. */
	search(pattern = '*'): CodeNameSearch<AssetMethodSummary> {
		const query = this.#twinfield.finder(FinderType.AssetMethods).pattern(pattern);

		return CodeNameSearch.forCompany(query, codeNameSummaryMapper('asset method'));
	}

	/**
	 * Twinfield has no `<read>` for asset methods: an `<assetmethod>` with only office and code reads it.
	 *
	 * @throws AssetMethodNotFoundError When there is no asset method with this code.
	 */
	async get(code: string, signal?: AbortSignal): Promise<AssetMethod> {
		const request = element('assetmethod', element('office', this.#companyCode()), element('code', code));

		return assetMethodFromXml(await this.#send(request, code, signal), await this.#twinfield.organisation(signal));
	}

	/** The asset method, or `undefined` when there is no asset method with this code. */
	async find(code: string, signal?: AbortSignal): Promise<AssetMethod | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof AssetMethodNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates an asset method. Reads first, so an existing one is never overwritten.
	 *
	 * @throws AssetMethodAlreadyExistsError When the code is already in use.
	 */
	async create(method: AssetMethodInput, signal?: AbortSignal): Promise<AssetMethod> {
		assetMethodXml(method, this.#companyCode());

		if ((await this.find(method.code, signal)) !== undefined) {
			throw new AssetMethodAlreadyExistsError(method.code);
		}

		return this.save(method, signal);
	}

	/**
	 * Changes an asset method. Reads first: a value you leave out keeps its current value.
	 *
	 * @throws AssetMethodNotFoundError When there is no asset method with this code.
	 */
	async update(code: string, changes: AssetMethodChanges, signal?: AbortSignal): Promise<AssetMethod> {
		return this.save(mergeAssetMethod(await this.get(code, signal), changes), signal);
	}

	/**
	 * Creates the asset method, or replaces it when the code exists (no existence check). Reads it back afterwards:
	 * the save response lacks `inuse`, so two requests.
	 */
	async save(method: AssetMethodInput, signal?: AbortSignal): Promise<AssetMethod> {
		await this.#send(assetMethodXml(method, this.#companyCode()), method.code, signal);

		return this.get(method.code, signal);
	}

	/**
	 * Deletes the asset method. When fixed assets use it, Twinfield hides it instead.
	 *
	 * @throws AssetMethodNotFoundError When there is no asset method with this code.
	 */
	async delete(code: string, signal?: AbortSignal): Promise<DeleteResult> {
		const status = await this.#changeStatus(code, 'deleted', signal);

		if (status === 'active') {
			throw new UnexpectedResponseError(`Asset method ${code} is still active after deleting it.`);
		}

		return status === 'hide' ? 'hidden' : 'deleted';
	}

	/**
	 * Makes a deleted or hidden asset method active again.
	 *
	 * @throws AssetMethodNotFoundError When there is no asset method with this code.
	 */
	async activate(code: string, signal?: AbortSignal): Promise<void> {
		await this.#changeStatus(code, 'active', signal);
	}

	async #changeStatus(
		code: string,
		status: 'active' | 'deleted',
		signal?: AbortSignal,
	): Promise<'active' | 'deleted' | 'hide'> {
		const request = elementWithAttributes(
			'assetmethod',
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
				throw AssetMethodNotFoundError.fromProcessXml(error, code) ?? error;
			}

			throw error;
		}
	}

	#companyCode(): string {
		const code = this.#twinfield.companyCode;

		if (code === undefined) {
			throw new CompanyError("Asset methods belong to a company: use company('1000') first.");
		}

		return code;
	}
}
