import list from '@solvebeam/twinfield-fixtures/rest/posting-rules-list.json?raw';
import { describe, expect, it } from 'vitest';
import { Twinfield } from '../../src/index.js';
import { mockFetch, organisation, staticTokens } from '../helpers.js';

const COMPANY_ID = 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9';
const RULES = `https://example.twinfield.com/Api/organisations/${organisation.id}/companies/${COMPANY_ID}/bookkeeping/postingrule`;

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const postingRules = new Twinfield({ tokens: staticTokens(), fetch }).company('1000', COMPANY_ID).postingRules;

	return { postingRules, requests };
}

describe('postingRules.modifiedSince', () => {
	it('lists posting rules', async () => {
		const { postingRules, requests } = client(
			new Response(list, { status: 200, headers: { 'Content-Type': 'application/json' } }),
		);

		const page = await postingRules.modifiedSince(new Date('2000-01-01T00:00:00Z')).get();

		expect(requests[0]?.url).toBe(`${RULES}?modifiedSince=2000-01-01T00%3A00%3A00.000Z`);
		expect(page.total).toBe(4);
		expect(page.items[1]).toMatchObject({
			company: { organisation, code: '1000' },
			id: '7fdff049-7d43-8634-4455-cad193cc1b93',
			type: 'sales',
			accountId: '8292e809-2d32-ff21-7699-95fdc3f0277f',
			currencyId: 'bf5d11f6-5aac-8b3f-8f8e-e80d1b09671e',
			amount: '926.00',
			description: '91469',
			version: 1,
			created: '2012-08-20T10:11:58.607Z',
			modifiedBy: 'HXPEQ',
		});
		expect(page.items[1]?.lines).toHaveLength(3);
		expect(page.items[1]?.lines[0]).toEqual({
			generalLedgerAccountId: '87fd15e7-c15e-4ce4-d2a5-ea5f324187db',
			destinationCompanyId: null,
			costCenterId: null,
			projectId: null,
			vatCodeId: '7ca47291-e8e3-84cf-d54a-54227feeea88',
			ratio: '78.4',
			description: 'Rdtlxmzqbxjd tszilev dnecalqj 57554',
		});
		// Rules without amount or currency, and an empty description.
		expect(page.items[0]).toMatchObject({ amount: null, currencyId: null, description: null, lines: [] });
		expect(page.items[3]?.type).toBe('purchase');
		expect(page.items[3]?.lines[0]?.destinationCompanyId).toBe('8fb7b3b5-d238-771d-5953-778fc395b014');
		expect(page.items[3]?.lines[0]?.ratio).toBeNull();
	});

	it('takes a moment with an offset and refuses one without time zone', () => {
		const { postingRules } = client();

		expect(() => postingRules.modifiedSince('2000-01-01T00:00:00')).toThrow(TypeError);
		expect(() => postingRules.modifiedSince(new Date(Number.NaN))).toThrow(TypeError);
		expect(postingRules.modifiedSince('2000-01-01T00:00:00+01:00')).toBeDefined();
	});
});
