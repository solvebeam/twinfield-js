import psd2 from '@solvebeam/twinfield-fixtures/rest/bank-feeds-psd2.json?raw';
import { describe, expect, it } from 'vitest';
import { Twinfield, UnexpectedResponseError } from '../../src/index.js';
import { mockFetch, organisation, staticTokens } from '../helpers.js';

const COMPANY_ID = 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9';
const FEEDS = `https://example.twinfield.com/Api/organisations/${organisation.id}/companies/${COMPANY_ID}/banks/feeds/psd2`;

function json(text: string): Response {
	return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const bankFeeds = new Twinfield({ tokens: staticTokens(), fetch }).company('1000', COMPANY_ID).bankFeeds;

	return { bankFeeds, requests };
}

describe('bankFeeds.psd2', () => {
	it('lists PSD2 feeds', async () => {
		const { bankFeeds, requests } = client(json(psd2));

		const page = await bankFeeds.psd2().inAllCompanies().expiresBetween(null, new Date('2026-12-31T00:00:00Z')).get();

		expect(requests[0]?.url).toBe(`${FEEDS}?requestedCompanies=all&expiresOnTo=2026-12-31T00%3A00%3A00.000Z`);
		expect(page.total).toBe(1);
		expect(page.items).toEqual([
			{
				id: '3f2504e0-4f89-11d3-9a0c-0305e82c3301',
				consentOn: '2026-02-01T09:15:00Z',
				expiresOn: '2026-07-31T09:15:00Z',
				account: {
					id: '6fa459ea-ee8a-3ca4-894e-db77e160355e',
					bankAccountId: '16fd2706-8baf-433b-82eb-8c7fada847da',
					companyId: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
					companyCode: '1000',
					companyName: 'Example Holding B.V.',
					iban: 'NL91ABNA0417164300',
				},
			},
		]);
	});

	it('lists the feeds of the current company by default', async () => {
		const { bankFeeds, requests } = client(json('{"items":[],"total":0,"filteredTotal":0}'));

		expect((await bankFeeds.psd2().get()).items).toEqual([]);
		expect(requests[0]?.url).toBe(`${FEEDS}?requestedCompanies=current`);
	});

	it('filters with a pattern, moments with an offset, and a sort order', async () => {
		const { bankFeeds, requests } = client(json('{"items":[],"total":0,"filteredTotal":0}'));

		await bankFeeds
			.psd2()
			.pattern('NL91*')
			.expiresBetween('2026-11-01T00:00:00+01:00', null)
			.orderBy('expiresOn', false)
			.get();

		const query = new URL(requests[0]?.url ?? '').searchParams;

		expect(query.get('searchPattern')).toBe('NL91*');
		expect(query.get('expiresOnFrom')).toBe('2026-11-01T00:00:00+01:00');
		expect(query.has('expiresOnTo')).toBe(false);
		expect(query.get('orderBy')).toBe('expiresOn');
		expect(query.get('asc')).toBe('false');
	});

	it.each([
		['a date without time', '2026-12-31'],
		['a moment without time zone', '2026-12-31T00:00:00'],
		['a moment that does not exist', '2026-13-45T00:00:00Z'],
	])('refuses %s', (_, value) => {
		const { bankFeeds } = client();

		expect(() => bankFeeds.psd2().expiresBetween(value, null)).toThrow(TypeError);
	});

	it('refuses an invalid Date', () => {
		const { bankFeeds } = client();

		expect(() => bankFeeds.psd2().expiresBetween(null, new Date('nonsense'))).toThrow(
			new TypeError('Expires to is not a valid moment.'),
		);
	});

	it('refuses a feed without IBAN', async () => {
		const { bankFeeds } = client(json(psd2.replace('"iban": "NL91ABNA0417164300"', '"iban": null')));

		await expect(bankFeeds.psd2().get()).rejects.toBeInstanceOf(UnexpectedResponseError);
	});
});
