import page1 from '@solvebeam/twinfield-fixtures/soap/finder-offices-with-id-page-1.xml?raw';
import page2 from '@solvebeam/twinfield-fixtures/soap/finder-offices-with-id-page-2.xml?raw';
import officeRead from '@solvebeam/twinfield-fixtures/soap/office-read.xml?raw';
import { describe, expect, it } from 'vitest';
import { CompanyError, StaticAccessTokenProvider, Twinfield } from '../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from './helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens: staticTokens(), fetch }), requests };
}

function companyHeader(body: string | undefined): string | undefined {
	return /<CompanyCode>(.*?)<\/CompanyCode>/.exec(body ?? '')?.[1];
}

describe('company context', () => {
	it('sends the company code of the client, and none without company', async () => {
		const { twinfield, requests } = client(xmlResponse(page2), xmlResponse(page2), xmlResponse(page2));
		const company = twinfield.company('1000');

		await company.offices.search().get();
		await company.withoutCompany().offices.search().get();
		await twinfield.offices.search().get();

		expect(requests.map((request) => companyHeader(request.body))).toEqual(['1000', undefined, undefined]);
		expect(company.companyCode).toBe('1000');
		expect(company.withoutCompany().companyCode).toBeUndefined();
		expect(twinfield.companyCode).toBeUndefined();
	});

	it('makes a resource once per client, and one per company', () => {
		const { twinfield } = client();
		const company = twinfield.company('1000');

		expect(twinfield.customers).toBe(twinfield.customers);
		expect(company.customers).toBe(company.customers);
		expect(company.customers).not.toBe(twinfield.customers);
		expect(twinfield.company('1000').customers).not.toBe(company.customers);
	});

	it('shares the last rate limit between a client and its company clients', async () => {
		const { twinfield } = client(
			new Response(page2, { headers: { 'Content-Type': 'text/xml', 'X-RateLimit-Remaining': '7' } }),
		);

		await twinfield.company('1000').offices.search().get();

		expect(twinfield.lastRateLimit).toBeDefined();
		expect(twinfield.company('1001').lastRateLimit).toBe(twinfield.lastRateLimit);
	});

	it('takes an office or company reference', async () => {
		const { twinfield } = client(xmlResponse(page1));
		const [summary] = await twinfield.offices
			.search()
			.get()
			.then((page) => page.items);

		if (summary === undefined) {
			throw new Error('No office');
		}

		const company = twinfield.company(summary);

		expect(company.companyCode).toBe('1000');
		// The summary brings the GUID along: no lookup.
		expect(await company.companyId()).toBe('0f8fad5b-d9cb-469f-a165-70867728950e');
		expect(await twinfield.company({ organisation, code: '1001' }).companyReference()).toEqual({
			organisation,
			code: '1001',
		});
	});

	it('refuses an office of another organisation on the first call', async () => {
		const { twinfield, requests } = client();
		const company = twinfield.company({ organisation: { id: 'other', code: 'OTHER' }, code: '1000' });

		await expect(company.offices.search().get()).rejects.toThrow(
			new CompanyError('Company 1000 belongs to organisation OTHER, but the access token to organisation EXAMPLE.'),
		);
		expect(requests).toHaveLength(0);
	});

	it('refuses an empty code and a company ID that is not a GUID', () => {
		const { twinfield } = client();

		expect(() => twinfield.company('')).toThrow(new TypeError('Company code must not be empty.'));
		expect(() => twinfield.company('1000', '1000')).toThrow(/^Company ID "1000" is not a GUID/);
	});

	it('looks up the company GUID once, also for concurrent callers', async () => {
		const { twinfield, requests } = client(xmlResponse(page1), xmlResponse(page2));
		const company = twinfield.company('1002');

		const ids = await Promise.all([company.companyId(), company.companyId(), twinfield.company('1001').companyId()]);

		expect(ids).toEqual([
			'f47ac10b-58cc-4372-a567-0e02b2c3d479',
			'f47ac10b-58cc-4372-a567-0e02b2c3d479',
			'7c9e6679-7425-40de-944b-e07fc1f90ae7',
		]);
		expect(requests).toHaveLength(2);
		// The lookup lists the offices without company.
		expect(companyHeader(requests[0]?.body)).toBeUndefined();
		expect(await twinfield.company('1000').companyId()).toBe('0f8fad5b-d9cb-469f-a165-70867728950e');
	});

	it('does not abort the shared GUID lookup when one caller aborts', async () => {
		const { twinfield, requests } = client(xmlResponse(page1), xmlResponse(page2));
		const controller = new AbortController();
		const aborted = twinfield.company('1002').companyId(controller.signal);
		const waiting = twinfield.company('1001').companyId();

		controller.abort(new Error('Stop.'));

		await expect(aborted).rejects.toThrow('Stop.');
		expect(await waiting).toBe('7c9e6679-7425-40de-944b-e07fc1f90ae7');
		expect(requests).toHaveLength(2);
	});

	it('refuses an aborted signal before the GUID lookup', async () => {
		const { twinfield, requests } = client();

		await expect(twinfield.company('1002').companyId(AbortSignal.abort(new Error('Stop.')))).rejects.toThrow('Stop.');
		expect(requests).toHaveLength(0);
	});

	it('remembers a company GUID given to company()', async () => {
		const { twinfield, requests } = client();

		twinfield.company('1000', 'FFE2C8B3-E7F0-4793-A059-FFBFE3C154A9');

		expect(await twinfield.company('1000').companyId()).toBe('ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9');
		expect(requests).toHaveLength(0);
	});

	it('throws CompanyError without company, or for a company the user has no access to', async () => {
		const { twinfield } = client(xmlResponse(page1), xmlResponse(page2));

		await expect(twinfield.companyId()).rejects.toThrow(CompanyError);
		await expect(twinfield.companyReference()).rejects.toThrow("The client has no company: use company('1000') first.");
		await expect(twinfield.company('9999').companyId()).rejects.toThrow(
			'Company 9999 is not in the offices of the user, so its GUID is unknown.',
		);
	});

	it('shares lastRateLimit with the clients of company()', async () => {
		const { twinfield } = client(
			xmlResponse(officeRead, {
				headers: { 'X-RateLimit-Limit': '100', 'X-RateLimit-Remaining': '42', 'X-RateLimit-Reset': '30' },
			}),
		);

		await twinfield.company('1000').offices.current();

		expect(twinfield.lastRateLimit?.remaining).toBe(42);
	});

	it('gives the organisation and user code of the access token', async () => {
		const tokens = new StaticAccessTokenProvider({
			accessToken: 'token',
			expiresAt: Date.now() + 60_000,
			clusterUrl: 'https://example.twinfield.com',
			userCode: 'JDOE',
			organisation,
		});
		const twinfield = new Twinfield({ tokens });

		expect(await twinfield.organisation()).toEqual(organisation);
		expect(await twinfield.userCode()).toBe('JDOE');
	});
});

describe('cluster URL', () => {
	function tokens(clusterUrl: string): StaticAccessTokenProvider {
		return new StaticAccessTokenProvider({
			accessToken: 'token-123',
			expiresAt: Date.now() + 3_600_000,
			clusterUrl,
			userCode: 'JDOE',
			organisation,
		});
	}

	it('does not send the access token to a cluster URL outside twinfield.com or without https', async () => {
		for (const clusterUrl of [
			'https://evil.example',
			'http://api.accounting.twinfield.com',
			'https://twinfield.com.evil.example',
			'not a url',
		]) {
			const { fetch, requests } = mockFetch();
			const twinfield = new Twinfield({ tokens: tokens(clusterUrl), fetch });

			await expect(twinfield.offices.list()).rejects.toMatchObject({ name: 'UntrustedClusterUrlError', clusterUrl });
			expect(requests).toHaveLength(0);
		}
	});

	it('sends it to a cluster URL that isTrustedClusterUrl allows', async () => {
		const { fetch, requests } = mockFetch(xmlResponse(page1), xmlResponse(page2));
		const twinfield = new Twinfield({
			tokens: tokens('http://proxy.internal:8080/'),
			fetch,
			isTrustedClusterUrl: (url) => url.host === 'proxy.internal:8080',
		});

		await twinfield.company('1000').companyId();

		expect(requests[0]?.url).toBe('http://proxy.internal:8080/webservices/finder.asmx');
	});
});
