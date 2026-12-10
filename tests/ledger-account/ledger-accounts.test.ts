import getAccount from '@solvebeam/twinfield-fixtures/rest/ledger-accounts-get.json?raw';
import list from '@solvebeam/twinfield-fixtures/rest/ledger-accounts-list.json?raw';
import { describe, expect, it } from 'vitest';
import { NotFoundError, Twinfield, UnexpectedResponseError } from '../../src/index.js';
import { mockFetch, organisation, staticTokens } from '../helpers.js';

const COMPANY_ID = 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9';
const ACCOUNT_ID = 'eaa7d23d-3182-ebbc-32f3-b62b55b1e3ba';
const ACCOUNTS = `https://example.twinfield.com/Api/organisations/${organisation.id}/companies/${COMPANY_ID}/bookkeeping/accounts`;

function json(body: unknown, status = 200): Response {
	return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' },
	});
}

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const ledgerAccounts = new Twinfield({ tokens: staticTokens(), fetch }).company('1000', COMPANY_ID).ledgerAccounts;

	return { ledgerAccounts, requests };
}

function account(code: string): Record<string, unknown> {
	return {
		id: '0f8fad5b-d9cb-469f-a165-70867728950e',
		code,
		name: `Account ${code}`,
		type: 'profitAndLoss',
		subanalysis: 'allowed',
		defaultParentAccountId: null,
	};
}

describe('ledgerAccounts', () => {
	it('searches a page', async () => {
		const { ledgerAccounts, requests } = client(json(list));

		const page = await ledgerAccounts
			.search('17*')
			.types('balance', 'profitAndLoss')
			.modifiedSince('2026-01-01T00:00:00+00:00')
			.orderByName(false)
			.limit(5)
			.get();

		expect(page.items).toHaveLength(5);
		expect(page.total).toBe(2799);
		expect(page.filteredTotal).toBe(2778);
		expect(page.hasMore).toBe(true);
		expect(page.items[0]).toEqual({
			company: { organisation, code: '1000' },
			id: ACCOUNT_ID,
			code: '17733',
			name: 'Hkwpbsxsqsknwegmlib cccpib nmy dqltrkepnl qx uhzetwaz isc vbjffzwf',
			type: 'balance',
			subAnalysis: 'required',
			defaultParentAccountId: null,
		});
		expect(requests[0]?.url).toBe(
			`${ACCOUNTS}?searchPattern=17*&types=balance%2CprofitAndLoss&modifiedSince=2026-01-01T00%3A00%3A00%2B00%3A00` +
				'&orderBy=name&asc=false&limit=5',
		);
	});

	it('lists all pages', async () => {
		const { ledgerAccounts, requests } = client(
			json({ items: [account('1000'), account('1001')], total: 3, filteredTotal: 3 }),
			json({ items: [account('1002')], total: 3, filteredTotal: 3 }),
		);

		const accounts = await ledgerAccounts.search().limit(2).toArray();

		expect(accounts.map((item) => item.code)).toEqual(['1000', '1001', '1002']);
		expect(accounts[0]?.subAnalysis).toBe('optional');
		expect(requests[0]?.url).toBe(`${ACCOUNTS}?limit=2`);
		expect(requests[1]?.url).toBe(`${ACCOUNTS}?limit=2&offset=2`);
	});

	it('sorts by code, takes a Date and removes the type filter', async () => {
		const { ledgerAccounts, requests } = client(json({ items: [], total: 0, filteredTotal: 0 }));

		await ledgerAccounts
			.search()
			.types('debtor')
			.types()
			.modifiedSince(new Date('2026-01-01T00:00:00Z'))
			.orderByCode()
			.get();

		expect(requests[0]?.url).toBe(`${ACCOUNTS}?modifiedSince=2026-01-01T00%3A00%3A00.000Z&orderBy=code&asc=true`);
	});

	it('gets one account by GUID, in lower case', async () => {
		const { ledgerAccounts, requests } = client(json(getAccount));

		const result = await ledgerAccounts.get(ACCOUNT_ID.toUpperCase());

		expect(result.code).toBe('17733');
		expect(requests[0]?.url).toBe(`${ACCOUNTS}/${ACCOUNT_ID}`);
	});

	it('throws when not found, and find gives undefined', async () => {
		const { ledgerAccounts } = client(
			json('"Requested resource was not found"', 404),
			json('"Requested resource was not found"', 404),
		);

		await expect(ledgerAccounts.get(ACCOUNT_ID)).rejects.toThrow(NotFoundError);
		expect(await ledgerAccounts.find(ACCOUNT_ID)).toBeUndefined();
	});

	it('finds an account, and passes on other errors', async () => {
		const { ledgerAccounts } = client(json(getAccount), json({ ...account('1000'), type: 'other' }));

		expect((await ledgerAccounts.find(ACCOUNT_ID))?.id).toBe(ACCOUNT_ID);
		await expect(ledgerAccounts.find(ACCOUNT_ID)).rejects.toBeInstanceOf(UnexpectedResponseError);
	});

	it('refuses a code as ID', async () => {
		const { ledgerAccounts, requests } = client();

		await expect(ledgerAccounts.get('8000')).rejects.toThrow(TypeError);
		expect(requests).toHaveLength(0);
	});

	it.each<[string, Record<string, unknown>, string]>([
		['an unknown type', { type: 'other' }, 'type is "other", expected one of activity'],
		['an unknown subanalysis', { subanalysis: 'maybe' }, 'subanalysis is "maybe", expected mandatory, forbidden'],
		['an empty name', { name: '' }, 'name is "", expected a non-empty string.'],
	])('refuses %s', async (_, change, message) => {
		const { ledgerAccounts } = client(json({ ...account('1000'), ...change }));

		await expect(ledgerAccounts.get(ACCOUNT_ID)).rejects.toThrow(message);
	});

	it('refuses an unknown type filter and a moment without time zone', () => {
		const { ledgerAccounts } = client();

		expect(() => ledgerAccounts.search().types('ledger' as never)).toThrow(TypeError);
		expect(() => ledgerAccounts.search().modifiedSince('2026-01-01T00:00:00')).toThrow(TypeError);
	});
});
