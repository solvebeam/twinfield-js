import annual from '@solvebeam/twinfield-fixtures/rest/budgets-annual.json?raw';
import getBudget from '@solvebeam/twinfield-fixtures/rest/budgets-get.json?raw';
import line from '@solvebeam/twinfield-fixtures/rest/budgets-line.json?raw';
import lines from '@solvebeam/twinfield-fixtures/rest/budgets-lines.json?raw';
import list from '@solvebeam/twinfield-fixtures/rest/budgets-list.json?raw';
import periods from '@solvebeam/twinfield-fixtures/rest/budgets-periods.json?raw';
import defaultDistribution from '@solvebeam/twinfield-fixtures/rest/spreading-templates-default-distribution.json?raw';
import { describe, expect, it } from 'vitest';
import { NotFoundError, Twinfield } from '../../src/index.js';
import { jsonResponse, mockFetch, organisation, staticTokens } from '../helpers.js';

const COMPANY_ID = 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9';
const BUDGET_ID = '0b729034-5138-6060-bd10-ad455c6d995c';
const ACCOUNT_ID = 'db528b85-21be-2de8-d376-f0a376a626ec';
const COST_CENTER_ID = '6f1c7b4e-0d3a-4c55-9a8e-1b2c3d4e5f60';
const TEMPLATE_ID = '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const BASE = `https://example.twinfield.com/Api/organisations/${organisation.id}/companies/${COMPANY_ID}/budgeting`;

function json(text: string, init: ResponseInit = {}): Response {
	return new Response(text, { status: 200, ...init, headers: { 'Content-Type': 'application/json', ...init.headers } });
}

function empty(status = 204, headers: Record<string, string> = {}): Response {
	return new Response(null, { status, headers });
}

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const company = new Twinfield({ tokens: staticTokens(), fetch }).company('1000', COMPANY_ID);

	return { budgets: company.budgets, templates: company.spreadingTemplates, requests };
}

const company = { organisation, code: '1000' };

const budget = {
	company,
	id: BUDGET_ID,
	code: '208',
	name: 'Pglvum',
	description: null,
	useSystemPeriods: false,
	createdAt: '2023-03-16T22:08:32.9085419Z',
	lastModifiedAt: '2023-03-16T22:08:32.9085419Z',
};

describe('budgets on the REST API', () => {
	it('finds a budget, or no budget for an unknown GUID', async () => {
		const { budgets } = client(json(getBudget), json('{"message":"Not found"}', { status: 404 }));

		expect(await budgets.find(BUDGET_ID)).toEqual(budget);
		expect(await budgets.find(BUDGET_ID)).toBeUndefined();
	});

	it('still has getById', async () => {
		const { budgets } = client(json(getBudget));

		expect(await budgets.getById(BUDGET_ID)).toEqual(budget);
	});

	it('lists and gets budgets', async () => {
		const { budgets, requests } = client(json(list), json(getBudget));

		const page = await budgets.list('2*').modifiedSince('2026-01-01T00:00:00Z').orderBy('code', false).get();

		expect(page).toEqual({ items: [budget], total: 1, filteredTotal: 1, offset: 0, hasMore: false });
		expect(await budgets.get(BUDGET_ID.toUpperCase())).toEqual(budget);
		expect(requests[0]?.url).toBe(
			`${BASE}/budgets?searchPattern=2*&modifiedSince=2026-01-01T00%3A00%3A00Z&orderBy=code&asc=false`,
		);
		expect(requests[1]?.url).toBe(`${BASE}/budgets/${BUDGET_ID}`);
	});

	it('checks the moment of modifiedSince', async () => {
		const { budgets, requests } = client(json(list));

		await budgets
			.list()
			.modifiedSince(new Date(Date.UTC(2026, 0, 1)))
			.get();

		expect(requests[0]?.url).toContain('modifiedSince=2026-01-01T00%3A00%3A00.000Z');
		expect(() => budgets.list().modifiedSince('2026-01-01')).toThrow(TypeError);
		expect(() => budgets.annual().modifiedSince('yesterday')).toThrow(TypeError);
		expect(() => budgets.lines(BUDGET_ID, 2026).modifiedSince(new Date(Number.NaN))).toThrow(TypeError);
	});

	it('creates, updates and deletes a budget', async () => {
		const { budgets, requests } = client(
			empty(201, { Location: `${BASE}/budgets/${BUDGET_ID.toUpperCase()}` }),
			json(getBudget),
			json(getBudget),
			empty(),
			json(getBudget),
			empty(),
		);

		expect(await budgets.create({ code: '208', name: 'Pglvum' })).toEqual(budget);
		await budgets.update(BUDGET_ID, { description: 'First draft', useSystemPeriods: true });
		await budgets.delete(BUDGET_ID);

		expect(requests.map((request) => request.method)).toEqual(['POST', 'GET', 'GET', 'PUT', 'GET', 'DELETE']);
		expect(requests[0]?.body).toBe('{"code":"208","name":"Pglvum","description":"","useSystemPeriods":false}');
		expect(requests[1]?.url).toBe(`${BASE}/budgets/${BUDGET_ID}`);
		expect(requests[3]?.body).toBe('{"name":"Pglvum","description":"First draft","useSystemPeriods":true}');
		await expect(budgets.create({ code: '', name: 'X' })).rejects.toThrow('Budget code must not be empty.');
		await expect(budgets.update(BUDGET_ID, { name: '' })).rejects.toThrow('Budget name must not be empty.');
		await expect(budgets.get('208')).rejects.toThrow('Budget ID "208" is not a GUID');
	});

	it('refuses a created budget without GUID in Location', async () => {
		await expect(client(empty(201)).budgets.create({ code: '1', name: 'X' })).rejects.toThrow(
			'Twinfield created the budget (HTTP 201) without its GUID in Location: "".',
		);
		await expect(
			client(empty(201, { Location: `${BASE}/budgets/${'-'.repeat(36)}` })).budgets.create({ code: '1', name: 'X' }),
		).rejects.toThrow('without its GUID in Location');
	});

	it('reads a file name leniently, and never a path', async () => {
		const file = (disposition: string) =>
			client(new Response('', { headers: { 'Content-Disposition': disposition } })).budgets.importTemplate();

		expect((await file('attachment; filename="100%.csv"')).fileName).toBe('100%.csv');
		expect((await file("attachment; filename=plain.csv; filename*=UTF-8''%C3%A9t%C3%A9.csv")).fileName).toBe('été.csv');
		expect((await file('attachment; filename="../../etc/passwd"')).fileName).toBe('passwd');
		expect((await file('attachment; filename=".."')).fileName).toBe('Budgets.csv');
	});

	it('lists annual budgets and periods', async () => {
		const { budgets, requests } = client(json(annual), json(periods), json('"No periods"', { status: 404 }));

		expect((await budgets.annual('2*').get()).items).toEqual([
			{
				budget: {
					...budget,
					createdAt: '2023-03-16T22:09:13.1903182Z',
					lastModifiedAt: '2023-03-16T22:09:13.1903182Z',
				},
				year: 2020,
				balance: '0',
			},
		]);

		const found = await budgets.periods(2020, { includeSystemPeriods: true });

		expect(found[0]).toEqual({ period: { year: 2020, number: 1 }, isSystem: false });
		expect(requests[0]?.url).toBe(`${BASE}/budgets/annual?searchPattern=2*`);
		expect(requests[1]?.url).toBe(`${BASE}/periods/2020?includeSystemPeriods=true`);
		await expect(budgets.periods(1999)).rejects.toThrow(NotFoundError);
	});

	it('reads lines', async () => {
		const { budgets, requests } = client(json(lines), json(line));

		const page = await budgets
			.lines(BUDGET_ID, 2020)
			.type('monetary')
			.generalLedgerAccount(ACCOUNT_ID)
			.period(1)
			.limit(3)
			.get();
		const read = await budgets.line(BUDGET_ID, {
			period: '2020/1',
			unitOfMeasure: 'monetary',
			generalLedgerAccountId: ACCOUNT_ID,
		});

		expect(page.filteredTotal).toBe(48);
		expect(page.items[0]).toEqual(read);
		expect(read).toEqual({
			budgetId: BUDGET_ID,
			period: { year: 2020, number: 1 },
			unitOfMeasure: 'monetary',
			generalLedgerAccountId: ACCOUNT_ID,
			costCenterId: null,
			projectId: null,
			debit: '0',
			credit: '0',
			createdAt: '2023-03-16T22:09:13.1903182Z',
			lastModifiedAt: '2023-03-16T22:09:13.1903182Z',
		});
		expect(requests[0]?.url).toBe(
			`${BASE}/budgets/${BUDGET_ID}/lines/2020?type=monetary&generalLedgerId=${ACCOUNT_ID}&period=1&limit=3`,
		);
		expect(requests[1]?.url).toBe(`${BASE}/budgets/${BUDGET_ID}/lines/2020/1/monetary/${ACCOUNT_ID}`);
	});

	it('writes lines', async () => {
		const { budgets, requests } = client(...Array.from({ length: 8 }, () => empty()), json(lines));
		const account = {
			unitOfMeasure: 'monetary',
			generalLedgerAccountId: ACCOUNT_ID,
			costCenterId: COST_CENTER_ID,
		} as const;
		const key = { ...account, period: { year: 2027, number: 3 } };

		await budgets.createLine(BUDGET_ID, key, '1000.00');
		await budgets.updateLine(BUDGET_ID, key, '0', '250.5');
		await budgets.deleteLine(BUDGET_ID, key);
		await budgets.deleteLines(BUDGET_ID, 2027);
		await budgets.copyLines(BUDGET_ID, 2026, 2027, '1.03');
		await budgets.spread(BUDGET_ID, 2027, { unitOfMeasure: 'monetary', generalLedgerAccountId: ACCOUNT_ID }, '1200', {
			spreadFor: 'credit',
			spreadingTemplate: 'SEASON',
		});
		await budgets.spread(BUDGET_ID, 2027, account, '12');
		await budgets.deleteAccountLines(BUDGET_ID, 2027, account);
		await budgets.accountLines(BUDGET_ID, 2027, account).get();

		const line = `${BASE}/budgets/${BUDGET_ID}/lines/2027/3/monetary/${ACCOUNT_ID}/${COST_CENTER_ID}`;

		expect(requests.map((request) => request.method)).toEqual([
			'POST',
			'PUT',
			'DELETE',
			'DELETE',
			'POST',
			'POST',
			'POST',
			'DELETE',
			'GET',
		]);
		expect(requests[0]?.url).toBe(line);
		expect(requests[0]?.body).toBe('{"debit":1000.00,"credit":0}');
		expect(requests[1]?.body).toBe('{"debit":0,"credit":250.5}');
		expect(requests[2]?.url).toBe(line);
		expect(requests[3]?.url).toBe(`${BASE}/budgets/${BUDGET_ID}/lines/2027`);
		expect(requests[4]?.url).toBe(`${BASE}/budgets/${BUDGET_ID}/lines/2026/copy`);
		expect(requests[4]?.body).toBe('{"targetYear":2027,"multiplier":1.03}');
		expect(requests[5]?.url).toBe(`${BASE}/budgets/${BUDGET_ID}/spread/2027/monetary/${ACCOUNT_ID}`);
		expect(requests[5]?.body).toBe('{"amount":1200,"spreadFor":"credit","spreadTemplate":"SEASON"}');
		expect(requests[6]?.body).toBe('{"amount":12,"spreadFor":"debit","spreadTemplate":null}');
		expect(requests[7]?.url).toBe(`${BASE}/budgets/${BUDGET_ID}/lines/2027/monetary/${ACCOUNT_ID}/${COST_CENTER_ID}`);
		expect(requests[8]?.url).toBe(`${BASE}/budgets/${BUDGET_ID}/lines/2027/monetary/${ACCOUNT_ID}/${COST_CENTER_ID}`);
	});

	it('checks line keys before sending', async () => {
		const { budgets, requests } = client();
		const key = { period: '2027/01', unitOfMeasure: 'monetary', generalLedgerAccountId: ACCOUNT_ID } as const;

		await expect(budgets.createLine(BUDGET_ID, { ...key, projectId: COST_CENTER_ID }, '1')).rejects.toThrow(
			'A budget line with a project needs a cost center as well.',
		);
		await expect(budgets.createLine(BUDGET_ID, { ...key, generalLedgerAccountId: '8000' }, '1')).rejects.toThrow(
			'General ledger account ID "8000" is not a GUID',
		);
		await expect(budgets.createLine(BUDGET_ID, key, '1,5')).rejects.toThrow('"1,5" is not a number');
		expect(() => budgets.accountLines(BUDGET_ID, 2027, { ...key, unitOfMeasure: 'kg' as 'monetary' })).toThrow(
			'Unit of measure must be one of monetary, qty1, qty2.',
		);
		expect(() => budgets.lines(BUDGET_ID, 2027).costCenter('x')).toThrow('Cost center ID "x" is not a GUID');
		expect(requests).toHaveLength(0);
	});

	it('imports and exports', async () => {
		const csv = 'Budget code,General ledger,Cost center,Project,Year,Period,Debit,Credit\r\n';
		const { budgets, requests } = client(
			new Response(csv, {
				headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename=Budgets.csv' },
			}),
			jsonResponse({ success: false, error: 'Unknown account', location: null, data: { row: 2 }, status: 200 }),
			new Response(csv, {
				headers: {
					'Content-Type': 'text/csv',
					'Content-Disposition': "attachment; filename*=UTF-8''Budget%20001_2020.csv",
				},
			}),
			new Response('xlsx', { headers: { 'Content-Type': 'application/octet-stream' } }),
		);

		const template = await budgets.importTemplate();
		const result = await budgets.import(template.contents);
		const exported = await budgets.export(BUDGET_ID, 2020);
		const xlsx = await budgets.export(BUDGET_ID, 2020, 'xlsx');

		expect(template.fileName).toBe('Budgets.csv');
		expect(template.contentType).toBe('text/csv');
		expect(new TextDecoder().decode(template.contents)).toBe(csv);
		expect(result).toEqual({ success: false, error: 'Unknown account', location: null, data: { row: 2 } });
		expect(requests[0]?.url).toBe(`${BASE}/budgets/import?fileType=csv`);
		expect(requests[1]?.headers.get('Content-Type')).toMatch(/^multipart\/form-data; boundary=/);
		expect(requests[1]?.body).toContain('filename="Budgets.csv"');
		expect(requests[1]?.body).toContain('Content-Type: text/csv');
		expect(requests[1]?.body).toContain(csv);
		expect(exported.fileName).toBe('Budget 001_2020.csv');
		expect(requests[2]?.url).toBe(`${BASE}/budgets/${BUDGET_ID}/export/2020?fileType=csv`);
		expect(xlsx.fileName).toBe('Budget.xlsx');
	});
});

describe('spreadingTemplates', () => {
	const template = {
		id: TEMPLATE_ID,
		code: 'SEASON',
		name: 'Season',
		distribution: [
			{ period: 1, weight: 2 },
			{ period: 2, weight: 1 },
		],
		lastModifiedAt: '2026-11-09T10:00:00',
	};

	it('reads, creates, updates and deletes templates', async () => {
		const { templates, requests } = client(
			json(defaultDistribution),
			jsonResponse({ items: [{ ...template, distribution: undefined }], total: 1, filteredTotal: 1 }),
			empty(201, { Location: `${BASE}/spreadingtemplates/${TEMPLATE_ID}/` }),
			jsonResponse(template),
			empty(),
			jsonResponse(template),
			empty(),
		);

		expect((await templates.defaultDistribution()).slice(0, 2)).toEqual([
			{ period: 1, weight: 1 },
			{ period: 2, weight: 1 },
		]);
		expect(
			(await templates.search('S*').withDistribution().modifiedSince('2026-01-01T00:00:00Z').orderBy('code').get())
				.items,
		).toEqual([{ company, ...template, distribution: [], lastModifiedAt: '2026-11-09T10:00:00Z' }]);

		const created = await templates.create('SEASON', 'Season', template.distribution);

		await templates.update(TEMPLATE_ID, 'Seasons', [{ period: 1, weight: 1 }]);
		await templates.delete(TEMPLATE_ID);

		expect(created).toEqual({ company, ...template, lastModifiedAt: '2026-11-09T10:00:00Z' });
		expect(requests[0]?.url).toBe(`${BASE}/spreadingtemplates/defaultdistribution`);
		expect(requests[1]?.url).toBe(
			`${BASE}/spreadingtemplates?searchPattern=S*&includeDistributionData=true&modifiedSince=2026-01-01T00%3A00%3A00Z&orderBy=code&asc=true`,
		);
		expect(requests[2]?.body).toBe(
			'{"code":"SEASON","name":"Season","distribution":[{"period":1,"weight":2},{"period":2,"weight":1}]}',
		);
		expect(requests[3]?.url).toBe(`${BASE}/spreadingtemplates/${TEMPLATE_ID}`);
		expect(requests[4]?.method).toBe('PUT');
		expect(requests[4]?.body).toBe('{"name":"Seasons","distribution":[{"period":1,"weight":1}]}');
		expect(requests[6]?.method).toBe('DELETE');
	});

	it('checks its arguments before sending', async () => {
		const { templates, requests } = client();

		await expect(templates.create('', 'X', [{ period: 1, weight: 1 }])).rejects.toThrow('must not be empty');
		await expect(templates.create('S', 'X', [])).rejects.toThrow('needs the weights of the periods');
		await expect(templates.update(TEMPLATE_ID, 'X', [{ period: -1, weight: 1 }])).rejects.toThrow(
			'Period and weight must be whole numbers',
		);
		await expect(templates.update(TEMPLATE_ID, '', [{ period: 1, weight: 1 }])).rejects.toThrow('must not be empty');
		await expect(templates.get('SEASON')).rejects.toThrow('is not a GUID');
		expect(requests).toHaveLength(0);
	});
});
