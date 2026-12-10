import finderError from '@solvebeam/twinfield-fixtures/soap/finder-error-option-not-allowed.xml?raw';
import missingId from '@solvebeam/twinfield-fixtures/soap/finder-offices-with-id-missing-id.xml?raw';
import page1 from '@solvebeam/twinfield-fixtures/soap/finder-offices-with-id-page-1.xml?raw';
import page2 from '@solvebeam/twinfield-fixtures/soap/finder-offices-with-id-page-2.xml?raw';
import withoutId from '@solvebeam/twinfield-fixtures/soap/finder-offices-without-id.xml?raw';
import { describe, expect, it } from 'vitest';
import { FinderError, FinderType, Twinfield, UnexpectedResponseError } from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens: staticTokens(), fetch }), requests };
}

describe('offices', () => {
	it('lists all offices across pages', async () => {
		const { twinfield, requests } = client(xmlResponse(page1), xmlResponse(page2));

		const offices = await twinfield.offices.list();

		expect(offices).toEqual([
			{
				organisation,
				code: '1000',
				name: 'Example Holding B.V.',
				companyId: '0f8fad5b-d9cb-469f-a165-70867728950e',
				country: 'NL',
				vatPeriod: 1,
				startingQuarter: 21,
			},
			{
				organisation,
				code: '1001',
				name: 'Example Retail & Co B.V.',
				companyId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
				country: 'NL',
				vatPeriod: 0,
				startingQuarter: 30,
			},
			{
				organisation,
				code: '1002',
				name: 'Example Services B.V.',
				companyId: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
				country: 'BE',
				vatPeriod: 2,
				startingQuarter: 21,
			},
		]);

		expect(requests).toHaveLength(2);
		expect(requests[0]?.url).toBe('https://example.twinfield.com/webservices/finder.asmx');
		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Search');
		expect(requests[0]?.body).toContain(
			'<soap:Header><Header><AccessToken>token-123</AccessToken></Header></soap:Header>',
		);
		expect(requests[0]?.body).toContain(
			'<Search><type>OFF</type><pattern>*</pattern><field>0</field><firstRow>1</firstRow><maxRows>100</maxRows>' +
				'<options><ArrayOfString><string>includeid</string><string>1</string></ArrayOfString></options></Search>',
		);
		expect(requests[1]?.body).toContain('<firstRow>3</firstRow>');
	});

	it('searches by code, page by page', async () => {
		const { twinfield, requests } = client(xmlResponse(page2));

		const page = await twinfield.offices.search('10*').inCode().offset(2).limit(10).get();

		expect(page.totalRows).toBe(3);
		expect(page.items.map((office) => office.code)).toEqual(['1002']);
		expect(requests[0]?.body).toContain(
			'<pattern>10*</pattern><field>1</field><firstRow>3</firstRow><maxRows>10</maxRows>',
		);
	});

	it('is async iterable', async () => {
		const { twinfield } = client(xmlResponse(page1), xmlResponse(page2));
		const codes: string[] = [];

		for await (const office of twinfield.offices.search()) {
			codes.push(office.code);
		}

		expect(codes).toEqual(['1000', '1001', '1002']);
	});

	it('counts with a single-row request', async () => {
		const { twinfield, requests } = client(xmlResponse(page1));

		expect(await twinfield.offices.search().count()).toBe(3);
		expect(requests[0]?.body).toContain('<maxRows>1</maxRows>');
	});

	it('rejects a row without company ID', async () => {
		const { twinfield } = client(xmlResponse(missingId));

		await expect(twinfield.offices.list()).rejects.toThrow(
			new UnexpectedResponseError(
				'Finder office row 0 has no code, name, company ID or country: ["1000","Example Holding B.V.","","NL","1","21"].',
			),
		);
	});

	it('rejects rows without the ID column', async () => {
		const { twinfield } = client(xmlResponse(withoutId));

		await expect(twinfield.offices.list()).rejects.toThrow(/has 5 columns, expected 6/);
	});

	it('throws a FinderError for error messages', async () => {
		const { twinfield } = client(xmlResponse(finderError));

		const error = await twinfield.offices.list().catch((e: unknown) => e);

		expect(error).toBeInstanceOf(FinderError);
		expect(error).toMatchObject({
			message: 'Finder OFF: Optie foo is niet toegestaan. (OptionNotAllowed)',
			type: 'OFF',
			messages: [
				{ type: 'Error', code: 'OptionNotAllowed', text: 'Optie foo is niet toegestaan.', parameters: ['foo'] },
			],
		});
	});

	it('records the last rate limit', async () => {
		const { twinfield } = client(xmlResponse(page2, { headers: { 'X-RateLimit-Remaining': '42' } }));

		await twinfield.offices.search().offset(2).get();

		expect(twinfield.lastRateLimit?.remaining).toBe(42);
	});
});

describe('finder', () => {
	it('refuses company and office options together', () => {
		const { twinfield } = client();

		expect(() => twinfield.finder(FinderType.Dimensions).option('company', '1000').option('office', '1001')).toThrow(
			TypeError,
		);
	});
});
