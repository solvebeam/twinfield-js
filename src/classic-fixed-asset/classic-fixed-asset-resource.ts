import { type DeleteResult, DimensionRequests } from '../dimension/dimension.js';
import { DimensionAlreadyExistsError, DimensionNotFoundError } from '../dimension/dimension-errors.js';
import type { CodeNameSearch } from '../finder/code-name-search.js';
import { codeNameSummaryMapper } from '../finder/code-name-summary.js';
import type { Twinfield } from '../twinfield.js';
import {
	type ClassicFixedAsset,
	type ClassicFixedAssetChanges,
	type ClassicFixedAssetInput,
	ClassicFixedAssetLockedError,
	type ClassicFixedAssetSummary,
	classicFixedAssetFromXml,
	classicFixedAssetXml,
	lockedChanges,
} from './classic-fixed-asset.js';

/**
 * Fixed assets of the classic module (dimension type `AST`): the third dimension (`dim3`) of transaction lines on
 * investment accounts. Companies on the new fixed assets module use `twinfield.fixedAssets` (REST API); the two
 * modules share no data.
 *
 * ```ts
 * const fixedAssets = twinfield.company('1000').classicFixedAssets;
 *
 * for await (const summary of fixedAssets.search().group('VEHICLES')) console.log(summary.code, summary.name);
 *
 * const asset = await fixedAssets.get('60010');
 * const created = await fixedAssets.create({
 *   name: 'Delivery van', // no code: Twinfield gives the next free one
 *   method: '5YLIN',
 *   costCenter: '00000',
 *   purchaseDate: '2026-03-15',
 *   depreciateFrom: '2026/04',
 * });
 * await fixedAssets.update('60010', { residualValue: '1000.00' });
 * await fixedAssets.delete(created.code); // 'deleted', or 'hidden' when it is in use
 * ```
 *
 * Twinfield refusals are thrown as `ProcessXmlError`, with the messages per element.
 *
 * @see https://developers.twinfield.com/documentation/api/master-data/fixed-assets/
 */
export class ClassicFixedAssetResource {
	readonly #requests: DimensionRequests;

	constructor(twinfield: Twinfield) {
		this.#requests = new DimensionRequests(twinfield, 'AST', 'Fixed asset', 'Fixed assets');
	}

	/** Fixed assets by code and name, e.g. `search('6*').inCode().get()`, or by group: `search().group('VEHICLES')`. */
	search(pattern = '*'): CodeNameSearch<ClassicFixedAssetSummary> {
		return this.#requests.search(pattern, codeNameSummaryMapper('fixed asset'));
	}

	/** @throws DimensionNotFoundError When there is no fixed asset with this code. */
	async get(code: string, signal?: AbortSignal): Promise<ClassicFixedAsset> {
		const dimension = await this.#requests.read(code, signal);

		return classicFixedAssetFromXml(dimension, await this.#requests.organisation(signal));
	}

	/** The fixed asset, or `undefined` when there is no fixed asset with this code. */
	async find(code: string, signal?: AbortSignal): Promise<ClassicFixedAsset | undefined> {
		try {
			return await this.get(code, signal);
		} catch (error) {
			if (error instanceof DimensionNotFoundError) {
				return undefined;
			}

			throw error;
		}
	}

	/**
	 * Creates a fixed asset. Without a code, Twinfield gives it the next free code; with a code, this reads first,
	 * so an existing asset is never overwritten.
	 *
	 * @throws DimensionAlreadyExistsError When the code is already in use.
	 * @throws ProcessXmlError When Twinfield refuses the asset, e.g. an unknown asset method.
	 */
	async create(asset: ClassicFixedAssetInput, signal?: AbortSignal): Promise<ClassicFixedAsset> {
		classicFixedAssetXml(asset, this.#requests.companyCode());

		if (asset.code !== undefined && (await this.find(asset.code, signal)) !== undefined) {
			throw new DimensionAlreadyExistsError('AST', asset.code);
		}

		return this.save(asset, signal);
	}

	/**
	 * Changes a fixed asset. Reads first, to check it exists and that no change touches a setting Twinfield has
	 * locked; then sends only the changes, so anything else stays as it is.
	 *
	 * @throws DimensionNotFoundError When there is no fixed asset with this code.
	 * @throws ClassicFixedAssetLockedError When a change touches a locked setting; nothing is sent.
	 * @throws ProcessXmlError When Twinfield refuses the changes.
	 */
	async update(code: string, changes: ClassicFixedAssetChanges, signal?: AbortSignal): Promise<ClassicFixedAsset> {
		const current = await this.get(code, signal);
		const [locked] = lockedChanges(current, changes);

		if (locked !== undefined) {
			throw new ClassicFixedAssetLockedError(code, locked);
		}

		return this.save({ ...changes, code, name: changes.name ?? current.name }, signal);
	}

	/** Creates the fixed asset, or changes it when the code exists (one request, no check). */
	async save(asset: ClassicFixedAssetInput, signal?: AbortSignal): Promise<ClassicFixedAsset> {
		const dimension = await this.#requests.save(classicFixedAssetXml(asset, this.#requests.companyCode()), signal);

		return classicFixedAssetFromXml(dimension, await this.#requests.organisation(signal));
	}

	/**
	 * Deletes the fixed asset. When it is used in a transaction, Twinfield hides it instead.
	 *
	 * @throws DimensionNotFoundError When there is no fixed asset with this code.
	 */
	delete(code: string, signal?: AbortSignal): Promise<DeleteResult> {
		return this.#requests.delete(code, signal);
	}

	/**
	 * Makes a deleted or hidden fixed asset active again.
	 *
	 * @throws DimensionNotFoundError When there is no fixed asset with this code.
	 */
	activate(code: string, signal?: AbortSignal): Promise<void> {
		return this.#requests.activate(code, signal);
	}
}
