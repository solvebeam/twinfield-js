import companyAndOffice from '@solvebeam/twinfield-fixtures/soap/finder-error-company-and-office.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CodeNameSearch,
	CompanyError,
	type CompanyReference,
	FinderError,
	FinderErrorCode,
	FinderType,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens: staticTokens(), fetch }), requests };
}

function searchResponse(rows: string[][], totalRows = rows.length): Response {
	const items = rows
		.map((row) => `<ArrayOfString>${row.map((value) => `<string>${value}</string>`).join('')}</ArrayOfString>`)
		.join('');

	return xmlResponse(
		'<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
			'<soap:Body><SearchResponse xmlns="http://www.twinfield.com/"><SearchResult/><data>' +
			`<TotalRows>${totalRows}</TotalRows><Columns><string>Code</string><string>Name</string></Columns>` +
			`<Items>${items}</Items></data></SearchResponse></soap:Body></soap:Envelope>`,
	);
}

interface VatCodeSummary {
	company: CompanyReference;
	code: string;
	name: string;
}

function vatCodes(twinfield: Twinfield): CodeNameSearch<VatCodeSummary> {
	return CodeNameSearch.forCompany(
		twinfield.finder(FinderType.VatCodes),
		([code = '', name = ''], _index, company) => ({
			company,
			code,
			name,
		}),
	);
}

function options(body: string | undefined): Record<string, string> {
	return Object.fromEntries(
		[...(body ?? '').matchAll(/<ArrayOfString><string>(.*?)<\/string><string>(.*?)<\/string><\/ArrayOfString>/g)]
			.filter((match) => match.index < (body ?? '').indexOf('</options>'))
			.map((match) => [match[1], match[2]]),
	);
}

describe('CodeNameSearch.forCompany', () => {
	it('gives the rows the company of the client', async () => {
		const { twinfield } = client(searchResponse([['VH', 'VAT high']]));

		const page = await vatCodes(twinfield.company('1000')).get();

		expect(page.items).toEqual([{ company: { organisation, code: '1000' }, code: 'VH', name: 'VAT high' }]);
	});

	it('gives the rows the company of the company option', async () => {
		const { twinfield, requests } = client(searchResponse([['VH', 'VAT high']]));

		const page = await vatCodes(twinfield.company('1000')).company('1001').get();

		expect(page.items[0]?.company.code).toBe('1001');
		expect(options(requests[0]?.body)).toEqual({ company: '1001' });
	});

	it('needs a company before the request', async () => {
		const { twinfield, requests } = client();

		await expect(vatCodes(twinfield).get()).rejects.toThrow(
			new CompanyError('Finder search VAT needs a company: use company() first, or the company option.'),
		);
		expect(requests).toHaveLength(0);
	});

	it('gives every row its own company in a search in all companies', async () => {
		const { twinfield, requests } = client(
			searchResponse([
				['VH', 'VAT high', '1000', '0f8fad5b-d9cb-469f-a165-70867728950e'],
				['VL', 'VAT low', '1001', '7c9e6679-7425-40de-944b-e07fc1f90ae7'],
			]),
		);

		const items = await vatCodes(twinfield).inAllCompanies().toArray();

		expect(items).toEqual([
			{ company: { organisation, code: '1000' }, code: 'VH', name: 'VAT high' },
			{ company: { organisation, code: '1001' }, code: 'VL', name: 'VAT low' },
		]);
		expect(options(requests[0]?.body)).toEqual({ company: '*' });
	});

	it('refuses a row of a search in all companies without company code', async () => {
		const { twinfield } = client(searchResponse([['VH', 'VAT high', '', '']]));

		await expect(vatCodes(twinfield).inAllCompanies().get()).rejects.toThrow(
			new UnexpectedResponseError(
				'Finder row 0 of a search in all companies has no company code: ["VH","VAT high","",""].',
			),
		);
	});

	it('refuses a search in all companies where Twinfield does not support it', async () => {
		const { twinfield } = client();

		expect(() => twinfield.offices.search().inAllCompanies()).toThrow(
			'Finder type OFF cannot search in all companies.',
		);
		await expect(vatCodes(twinfield).inAllCompanies().inBankAccount().get()).rejects.toThrow(
			/cannot be combined with inBankAccount/,
		);
		await expect(vatCodes(twinfield).inAllCompanies().finderQuery.companyReference()).rejects.toThrow(
			/is in all companies/,
		);
	});
});

describe('CodeNameSearch options', () => {
	it('sets the Finder options and search fields', async () => {
		const { twinfield, requests } = client(searchResponse([]));

		await vatCodes(twinfield.company('1000'))
			.modifiedSince('2026-01-31T09:30:05')
			.group('GRP*')
			.includeHidden()
			.dimensionType('DEB')
			.financialLevel(2)
			.ofDimension('1000')
			.withoutTaxGroup()
			.withoutAccessRules()
			.withMutualCompanies()
			.inAddress()
			.get();

		expect(options(requests[0]?.body)).toEqual({
			modifiedsince: '20260131093005',
			group: 'GRP*',
			includehidden: '1',
			dimtype: 'DEB',
			finlevel: '2',
			dim: '1000',
			withouttaxgroup: '1',
			accessrules: '0',
			mutualoffices: '1',
		});
		expect(requests[0]?.body).toContain('<field>4</field>');
	});

	it('checks its arguments', () => {
		const search = vatCodes(client().twinfield);

		expect(search.modifiedSince('2026-01-31').finderQuery.toSearch().xml).toContain(
			'<string>modifiedsince</string><string>20260131000000</string>',
		);
		expect(() => search.modifiedSince('31-01-2026')).toThrow(TypeError);
		expect(() => search.modifiedSince('2026-02-31')).toThrow(TypeError);
		expect(() => search.financialLevel(7)).toThrow(RangeError);
		expect(() => search.company('')).toThrow('Company code must not be empty.');
		expect(() => search.option('office', '1000').company('1001')).toThrow(/company and office cannot be used/);
	});

	it('reports Finder errors with their codes', async () => {
		const { twinfield } = client(xmlResponse(companyAndOffice));

		const error = await vatCodes(twinfield.company('1000'))
			.get()
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(FinderError);
		expect((error as FinderError).messages.map((message) => message.code)).toEqual([
			FinderErrorCode.OptionCompanyAndOptionOfficeCannotBeBothProvided,
			FinderErrorCode.ParameterOutOfRange,
		]);
		expect((error as FinderError).messages[1]?.parameters).toEqual(['field', '0', '4']);
	});
});
