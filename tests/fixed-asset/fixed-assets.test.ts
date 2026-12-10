import actions from '@solvebeam/twinfield-fixtures/rest/fixed-assets-actions.json?raw';
import actionsDisposed from '@solvebeam/twinfield-fixtures/rest/fixed-assets-actions-disposed.json?raw';
import classesGet from '@solvebeam/twinfield-fixtures/rest/fixed-assets-classes-get.json?raw';
import classesList from '@solvebeam/twinfield-fixtures/rest/fixed-assets-classes-list.json?raw';
import getAsset from '@solvebeam/twinfield-fixtures/rest/fixed-assets-get.json?raw';
import getDisposed from '@solvebeam/twinfield-fixtures/rest/fixed-assets-get-disposed.json?raw';
import groupsGet from '@solvebeam/twinfield-fixtures/rest/fixed-assets-groups-get.json?raw';
import list from '@solvebeam/twinfield-fixtures/rest/fixed-assets-list.json?raw';
import { describe, expect, it } from 'vitest';
import { NotFoundError, Twinfield, UnexpectedResponseError } from '../../src/index.js';
import { mockFetch, organisation, staticTokens } from '../helpers.js';

const COMPANY_ID = 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9';
const ASSET_ID = 'e14c0b05-3f46-de68-d605-f12a857fd49d';
const CLASS_ID = '40872dec-7eec-9c33-3fc0-66bf17f5e736';
const GROUP_ID = '16fd2706-8baf-433b-82eb-8c7fada847da';
const BASE = `https://example.twinfield.com/Api/organisations/${organisation.id}/companies/${COMPANY_ID}/fixedassets`;

function json(text: string, init: ResponseInit = {}): Response {
	return new Response(text, { status: 200, ...init, headers: { 'Content-Type': 'application/json', ...init.headers } });
}

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const fixedAssets = new Twinfield({ tokens: staticTokens(), fetch }).company('1000', COMPANY_ID).fixedAssets;

	return { fixedAssets, requests };
}

const company = { organisation, code: '1000' };

describe('fixedAssets', () => {
	it('searches fixed assets with all fields and filters', async () => {
		const { fixedAssets, requests } = client(json(list));

		const page = await fixedAssets
			.search('6*')
			.status('active')
			.regime('fiscal')
			.inClass(CLASS_ID.toUpperCase())
			.asOf('2026/6')
			.investedBetween('2020-01-01', null)
			.amountBetween('1000', '2500.5')
			.orderBy('code', false)
			.get();

		expect(requests[0]?.url).toBe(
			`${BASE}/assets?fields=*&searchPattern=6*&status=active&regime=fiscal&classId=${CLASS_ID}` +
				'&timeRelatedFiltersYear=2026&timeRelatedFiltersPeriodNumber=6&investmentFrom=2020-01-01' +
				'&amountFrom=1000.00&amountTo=2500.50&orderBy=code&asc=false',
		);
		expect(page).toMatchObject({ total: 8, filteredTotal: 8, hasMore: true });
		expect(page.items[0]).toEqual({
			company,
			id: ASSET_ID,
			code: '2',
			description: 'Vpkcdzypqxdz Phcyywhfi 49 jv Quqdqq',
			status: 'active',
			postingErrorMessage: expect.stringMatching(/^Udwwnkcsfjfzarfab/),
			lastDepreciatedPeriod: { year: 2021, number: 12 },
			investmentDate: '2020-03-25',
			firstUseDate: '2020-03-25',
			disposeDate: null,
			disposePrice: '0.00',
			netBookValue: '144101.00',
			purchaseValue: '955130.00',
			groupId: null,
			version: 11,
		});
		expect(page.items[1]?.postingErrorMessage).toBeNull();
	});

	it('checks the search filters', () => {
		const { fixedAssets } = client();

		expect(() => fixedAssets.search().inGroup('nope')).toThrow(TypeError);
		expect(() => fixedAssets.search().firstUsedBetween('2020-02-30', null)).toThrow(
			'From must be a date yyyy-mm-dd, "2020-02-30" given.',
		);
		expect(() => fixedAssets.search().amountBetween('1,5', null)).toThrow(TypeError);
		expect(() => fixedAssets.search().asOf('2026')).toThrow(RangeError);
	});

	it('gets a fixed asset', async () => {
		const { fixedAssets, requests } = client(json(getAsset));

		const asset = await fixedAssets.get(ASSET_ID);

		expect(requests[0]?.url).toBe(`${BASE}/assets/${ASSET_ID}?fields=*`);
		expect(asset).toMatchObject({
			company,
			id: ASSET_ID,
			code: '2',
			status: 'active',
			currency: 'EUR',
			supplierId: null,
			projectId: null,
			transactionIds: [],
			nextPeriodToDepreciate: { year: 2022, number: 1 },
			investmentDate: '2020-03-25',
			freeTexts: [null, null, null, null, null],
			licensePlate: null,
			taxReasonId: null,
			taxReasonAmount: null,
			locations: [],
			assetTypes: [
				{
					year: 2021,
					type1Id: '85e47a75-03af-e8f3-899e-a501ee2dcf65',
					type2Id: null,
					type2Required: false,
					type3Id: null,
					type3Required: false,
				},
			],
			currentPeriodNumbers: { fiscal: 10, commercial: 10, economic: 10 },
			classes: [{ id: CLASS_ID, year: 2021 }],
			costCenters: [{ id: 'e9bb54e1-1ee9-580e-6bea-e5705c37fd3e', from: { year: 2021, number: 12 } }],
			groups: {},
			isImportedWithMimicHistory: true,
			lastMimicPeriod: { year: 2021, number: 12 },
			purchaseValueAccount: {
				id: '0c45b9d2-7336-ea7f-0d85-59d93c7d4ecd',
				code: '58362',
				name: 'Zvnmdtbezaa kqltmpdmqhxhzwhy fk -nhngzhfua',
			},
			netBookValue: '144101.00',
			purchaseValue: '955130.00',
			version: 11,
		});
		expect(asset.depreciationSettings).toHaveLength(3);
		expect(asset.depreciationSettings[0]).toEqual({
			regime: 'fiscal',
			startPeriod: { year: 2021, number: 4 },
			startDate: '2020-03-25',
			remainderValue: '90207.00',
			isRemainderValueImplicit: false,
			stopValue: '0.00',
			methods: [{ method: 'straightLine', lifetimeType: 'linear', lifetime: '250', from: { year: 2021, number: 4 } }],
		});
		expect(asset.purchaseValues[0]).toEqual({
			regime: 'generic',
			amount: '502977.00',
			fromPeriodNumber: 1,
			origin: 'Uselex',
		});
	});

	it('gets a disposed fixed asset, with null lists', async () => {
		const { fixedAssets } = client(json(getDisposed));

		const asset = await fixedAssets.get('cb7bf956-0854-46d3-aa20-7dd6bd38aad8');

		expect(asset).toMatchObject({
			status: 'disposed',
			netBookValue: '1017.20',
			locations: [],
			partners: [],
			lastRevaluationPeriod: null,
		});
	});

	it('refuses a GUID that is no GUID before any request', async () => {
		const { fixedAssets, requests } = client();

		await expect(fixedAssets.get('60000')).rejects.toThrow(TypeError);
		expect(requests).toHaveLength(0);
	});

	it('throws NotFoundError for an unknown asset', async () => {
		const { fixedAssets } = client(json('{"message":"Not found"}', { status: 404 }));

		await expect(fixedAssets.get(ASSET_ID)).rejects.toThrow(NotFoundError);
	});

	it('finds no asset for an unknown GUID', async () => {
		const { fixedAssets } = client(json('{"message":"Not found"}', { status: 404 }));

		await expect(fixedAssets.find(ASSET_ID)).resolves.toBeUndefined();
	});

	it('reads the history of a fixed asset', async () => {
		const { fixedAssets, requests } = client(json(actions), json(actionsDisposed));

		const history = await fixedAssets.actions(ASSET_ID);

		expect(requests[0]?.url).toBe(`${BASE}/assets/${ASSET_ID}/actions`);
		expect(history[0]).toEqual({
			type: 'imported',
			timestamp: '2022-04-15T10:01:34Z',
			user: 'NCEPA',
			transactions: [],
		});
		expect(history[2]?.transactions).toEqual([
			{ dayBook: 'ACTIVA', number: 209806460 },
			{ dayBook: 'ACTIVA', number: 209806460 },
		]);
		expect((await fixedAssets.actions(ASSET_ID)).map((action) => action.type)).toContain('disposed');
	});

	it('refuses a transaction number that is no number', async () => {
		const { fixedAssets } = client(
			json(
				'{"actions":[{"action":"depreciated","timestamp":"2022-04-15T10:01:34Z","user":"X",' +
					'"transactions":[{"type":"ACTIVA","number":"A1"}]}]}',
			),
		);

		await expect(fixedAssets.actions(ASSET_ID)).rejects.toThrow(
			new UnexpectedResponseError('actions[0]/transactions[0]/number is "A1", expected a transaction number.'),
		);
	});

	it('lists and gets classes', async () => {
		const { fixedAssets, requests } = client(json(classesList), json(classesGet));

		const page = await fixedAssets.classes('O*').orderBy('name').get();
		const fixedAssetClass = await fixedAssets.getClass(CLASS_ID);

		expect(requests[0]?.url).toBe(`${BASE}/classes?fields=*&searchPattern=O*&orderBy=name&asc=true`);
		expect(page.items).toHaveLength(7);
		expect(page.items[0]).toEqual({
			company,
			id: CLASS_ID,
			name: 'Oqrrhxky',
			method: 'straightLine',
			lifetimeType: 'linear',
			lifetime: '130',
			used: true,
			version: 3,
		});
		expect(requests[1]?.url).toBe(`${BASE}/classes/${CLASS_ID}?fields=*`);
		expect(fixedAssetClass).toMatchObject({
			code: 'SLINVFWP',
			name: 'Oqrrhxky',
			activationStatus: 'active',
			used: true,
			purchaseValueAccountId: '0c45b9d2-7336-ea7f-0d85-59d93c7d4ecd',
			revaluationDepreciationProfitAndLossAccountId: '0bd22c05-94df-9e64-c768-cfe1439930bd',
			version: 3,
		});
		expect(fixedAssetClass.depreciationSettings[1]).toEqual({
			regime: 'commercial',
			method: 'straightLine',
			lifetimeType: 'linear',
			lifetime: '130',
		});
	});

	it('lists and gets groups with stop values', async () => {
		const { fixedAssets, requests } = client(
			json(`{"items":[{"id":"${GROUP_ID}","name":"Vehicles"}],"total":1,"filteredTotal":1}`),
			json(groupsGet),
		);

		const page = await fixedAssets.groups().get();
		const group = await fixedAssets.getGroup(GROUP_ID);

		expect(requests[0]?.url).toBe(`${BASE}/groups`);
		expect(page.items).toEqual([{ company, id: GROUP_ID, name: 'Vehicles' }]);
		expect(group).toEqual({
			company,
			id: GROUP_ID,
			name: 'Vehicles',
			startYear: 2025,
			stopValues: { 2026: { fiscal: '1000.00', commercial: '500.00' } },
			version: 2,
		});
	});

	it('queues, polls and downloads a reconciliation report', async () => {
		const { fixedAssets, requests } = client(
			new Response(null, { status: 202, headers: { Location: `${BASE}/backgroundreports/42/status` } }),
			new Response(null, { status: 200 }),
			new Response(null, { status: 303, headers: { Location: 'download' } }),
			json('{"lines":[]}'),
		);

		const id = await fixedAssets.queueReconciliationReport({
			period: '2026/12',
			regime: 'fiscal',
			statusFrom: 'active',
			classCodeFrom: 'GEBOUWEN',
		});

		expect(id).toBe('42');
		await expect(fixedAssets.isReconciliationReportReady(id)).resolves.toBe(false);
		await expect(fixedAssets.isReconciliationReportReady(id)).resolves.toBe(true);

		const file = await fixedAssets.downloadReconciliationReport(id);

		expect(new TextDecoder().decode(file.contents)).toBe('{"lines":[]}');
		expect(file).toMatchObject({ contentType: 'application/json', fileName: 'reconciliation-report.json' });
		expect(requests[0]).toMatchObject({
			method: 'POST',
			url: `${BASE}/backgroundreports/reconciliation?year=2026&periodNumber=12&regime=fiscal&assetStatusFrom=active&classCodeFrom=GEBOUWEN`,
		});
		expect(requests[1]).toMatchObject({ url: `${BASE}/backgroundreports/42/status`, redirect: 'manual' });
		expect(requests[3]?.url).toBe(`${BASE}/backgroundreports/42/download`);
	});

	it('throws when a queued report has no ID', async () => {
		const { fixedAssets } = client(new Response(null, { status: 202 }));

		await expect(fixedAssets.queueReconciliationReport({ period: '2026/12', regime: 'fiscal' })).rejects.toThrow(
			new UnexpectedResponseError(
				'The reconciliation report was queued (HTTP 202) without a report ID in Location: "".',
			),
		);
	});
});
