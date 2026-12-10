import { orUndefined, UnexpectedResponseError } from '../errors.js';
import { toGuid } from '../guid.js';
import { type PeriodInput, toPeriod } from '../period/period.js';
import { NotFoundError } from '../rest/rest-errors.js';
import { type RestFile, restFileFromResponse } from '../rest/rest-file.js';
import type { Twinfield } from '../twinfield.js';
import {
	type FixedAsset,
	type FixedAssetAction,
	type FixedAssetClass,
	type FixedAssetGroup,
	type FixedAssetRegime,
	type FixedAssetStatus,
	fixedAssetActionFromJson,
	fixedAssetClassFromJson,
	fixedAssetClassSummaryFromJson,
	fixedAssetFromJson,
	fixedAssetGroupFromJson,
	fixedAssetGroupSummaryFromJson,
	fixedAssetSummaryFromJson,
} from './fixed-asset.js';
import { FixedAssetClassSearch, FixedAssetGroupSearch, FixedAssetSearch } from './fixed-asset-search.js';

const PATH = '/organisations/{organisationId}/companies/{companyId}/fixedassets';

/** Without `fields`, the REST API returns only the default fields (id, code, …). */
const ALL_FIELDS = { fields: '*' };

/**
 * What to put in a fixed asset reconciliation report: the values of the assets up to a period, in one regime,
 * optionally of a range of statuses and classes or one location.
 */
export interface ReconciliationReportRequest {
	/** E.g. `'2026/12'`. */
	readonly period: PeriodInput;
	readonly regime: FixedAssetRegime;
	readonly statusFrom?: FixedAssetStatus | undefined;
	readonly statusTo?: FixedAssetStatus | undefined;
	/** Class codes, e.g. `GEBOUWEN`. */
	readonly classCodeFrom?: string | undefined;
	readonly classCodeTo?: string | undefined;
	readonly location?: string | undefined;
}

/**
 * Fixed assets of the new fixed assets module (REST API): assets with their depreciation per regime and history,
 * classes, groups and the reconciliation report. Read-only; scope `readFixedAssets`.
 *
 * ```ts
 * const fixedAssets = twinfield.company('1000').fixedAssets;
 *
 * for await (const summary of fixedAssets.search().status('active')) {
 *   console.log(summary.code, summary.description, summary.netBookValue);
 * }
 *
 * const asset = await fixedAssets.get(id);
 * const history = await fixedAssets.actions(asset.id);
 * ```
 *
 * Twinfield has two fixed assets modules that share no data. This is the new one; the classic module (dimension
 * type `AST`, XML web services) is `twinfield.classicFixedAssets`.
 *
 * @see https://api.accounting.twinfield.com/Api/swagger/ui/index#!/Fixed32Assets32Assets
 */
export class FixedAssetResource {
	readonly #twinfield: Twinfield;

	constructor(twinfield: Twinfield) {
		this.#twinfield = twinfield;
	}

	/** Fixed assets, with filters, e.g. `search('60*').status('active').get()`. */
	search(pattern = '*'): FixedAssetSearch {
		const search = new FixedAssetSearch(this.#twinfield, `${PATH}/assets`, fixedAssetSummaryFromJson, ALL_FIELDS);

		return pattern === '*' ? search : search.pattern(pattern);
	}

	/**
	 * @param id GUID of the asset.
	 * @throws NotFoundError When the company has no asset with this GUID.
	 */
	async get(id: string, signal?: AbortSignal): Promise<FixedAsset> {
		const path = `${PATH}/assets/${toGuid(id, 'Fixed asset ID')}`;
		const response = await this.#twinfield.rest('GET', path, { query: ALL_FIELDS, signal });

		return fixedAssetFromJson(response.json(), await this.#twinfield.companyReference(signal));
	}

	/** The asset, or `undefined` when the company has no asset with this GUID. */
	async find(id: string, signal?: AbortSignal): Promise<FixedAsset | undefined> {
		return orUndefined(this.get(id, signal), NotFoundError);
	}

	/**
	 * The history of an asset: created, activated, depreciated, …, oldest first, with the transactions each action
	 * posted.
	 *
	 * @throws NotFoundError When the company has no asset with this GUID.
	 */
	async actions(id: string, signal?: AbortSignal): Promise<FixedAssetAction[]> {
		const path = `${PATH}/assets/${toGuid(id, 'Fixed asset ID')}/actions`;
		const response = await this.#twinfield.rest('GET', path, { signal });

		return response.json().list('actions').map(fixedAssetActionFromJson);
	}

	/** Fixed asset classes, e.g. `classes('G*').get()`. */
	classes(pattern = '*'): FixedAssetClassSearch {
		const search = new FixedAssetClassSearch(
			this.#twinfield,
			`${PATH}/classes`,
			fixedAssetClassSummaryFromJson,
			ALL_FIELDS,
		);

		return pattern === '*' ? search : search.pattern(pattern);
	}

	/** @throws NotFoundError When the company has no class with this GUID. */
	async getClass(id: string, signal?: AbortSignal): Promise<FixedAssetClass> {
		const path = `${PATH}/classes/${toGuid(id, 'Class ID')}`;
		const response = await this.#twinfield.rest('GET', path, { query: ALL_FIELDS, signal });

		return fixedAssetClassFromJson(response.json(), await this.#twinfield.companyReference(signal));
	}

	/** Fixed asset groups. */
	groups(): FixedAssetGroupSearch {
		return new FixedAssetGroupSearch(this.#twinfield, `${PATH}/groups`, fixedAssetGroupSummaryFromJson);
	}

	/** @throws NotFoundError When the company has no group with this GUID. */
	async getGroup(id: string, signal?: AbortSignal): Promise<FixedAssetGroup> {
		const path = `${PATH}/groups/${toGuid(id, 'Group ID')}`;
		const response = await this.#twinfield.rest('GET', path, { query: ALL_FIELDS, signal });

		return fixedAssetGroupFromJson(response.json(), await this.#twinfield.companyReference(signal));
	}

	/**
	 * Queues a reconciliation report; Twinfield makes it in the background. Returns the report ID for
	 * `isReconciliationReportReady()` and `downloadReconciliationReport()`.
	 *
	 * @throws UnexpectedResponseError When Twinfield gives no report ID.
	 */
	async queueReconciliationReport(request: ReconciliationReportRequest, signal?: AbortSignal): Promise<string> {
		const { year, number } = toPeriod(request.period);
		const response = await this.#twinfield.rest('POST', `${PATH}/backgroundreports/reconciliation`, {
			query: {
				year,
				periodNumber: number,
				regime: request.regime,
				location: request.location,
				assetStatusFrom: request.statusFrom,
				assetStatusTo: request.statusTo,
				classCodeFrom: request.classCodeFrom,
				classCodeTo: request.classCodeTo,
			},
			signal,
		});
		const location = response.headers.get('Location') ?? '';
		const match = /\/backgroundreports\/([^/?]+)/.exec(location);

		if (match?.[1] === undefined) {
			throw new UnexpectedResponseError(
				`The reconciliation report was queued (HTTP ${response.status}) without a report ID in Location: "${location}".`,
			);
		}

		return decodeURIComponent(match[1]);
	}

	/**
	 * `true` when the report is ready (a redirect to the download), `false` while Twinfield still makes it (HTTP
	 * 200). The redirect is not followed.
	 */
	async isReconciliationReportReady(reportId: string, signal?: AbortSignal): Promise<boolean> {
		const response = await this.#twinfield.rest('GET', `${reportPath(reportId)}/status`, {
			redirect: 'manual',
			signal,
		});

		// A browser gives an opaque redirect (status 0); other runtimes the 303 itself.
		return response.status === 0 || (response.status >= 300 && response.status < 400);
	}

	/**
	 * The report, as JSON.
	 *
	 * @throws NotFoundError When the report is not ready or does not exist.
	 */
	async downloadReconciliationReport(reportId: string, signal?: AbortSignal): Promise<RestFile> {
		const response = await this.#twinfield.rest('GET', `${reportPath(reportId)}/download`, { signal });

		return restFileFromResponse(response, 'reconciliation-report.json');
	}
}

function reportPath(reportId: string): string {
	return `${PATH}/backgroundreports/${encodeURIComponent(reportId)}`;
}
