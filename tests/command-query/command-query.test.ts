import periodFault from '@solvebeam/twinfield-fixtures/soap/period-fault-year-not-found.xml?raw';
import periodProcess from '@solvebeam/twinfield-fixtures/soap/period-process.xml?raw';
import periodYears from '@solvebeam/twinfield-fixtures/soap/period-years.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CommandQueryFaultError,
	CompanyError,
	Nil,
	ResultReader,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens: staticTokens(), fetch }), requests };
}

function resultResponse(type: string, content: string): Response {
	return xmlResponse(
		'<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>' +
			`<Result xsi:type="x:${type}" xmlns="http://www.twinfield.com/" ` +
			'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:x="urn:x">' +
			`${content}</Result></s:Body></s:Envelope>`,
	);
}

describe('query', () => {
	it('sends a Command & Query envelope and reads the result', async () => {
		const { twinfield, requests } = client(xmlResponse(periodYears));

		const result = await twinfield.company('1000').query('PeriodService', { type: 'GetYears' }, 'GetYearsResult');

		expect(result.ints('Years')).toEqual([2023, 2024, 2025]);
		expect(requests[0]?.url).toBe('https://example.twinfield.com/webservices/PeriodService.svc');
		expect(requests[0]?.headers.get('SOAPAction')).toBe('"http://www.twinfield.com/PeriodService/Query"');
		expect(requests[0]?.body).toBe(
			'<?xml version="1.0" encoding="UTF-8"?>' +
				'<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Header>' +
				'<Authentication xmlns="http://www.twinfield.com/" ' +
				'xmlns:h="http://schemas.datacontract.org/2004/07/Twinfield.WebServices.Shared">' +
				'<h:AccessToken>token-123</h:AccessToken><h:CompanyCode>1000</h:CompanyCode></Authentication>' +
				'</s:Header><s:Body>' +
				'<Query xmlns="http://www.twinfield.com/" xmlns:i="http://www.w3.org/2001/XMLSchema-instance" ' +
				'xmlns:a="http://schemas.datacontract.org/2004/07/Twinfield.WebServices.PeriodService" ' +
				'i:type="a:GetYears"></Query></s:Body></s:Envelope>',
		);
	});

	it('writes fields in order: nested, nil, booleans, and leaves out null and undefined', async () => {
		const { twinfield, requests } = client(xmlResponse(periodProcess));

		await twinfield.company('1000').process('BankBookService', {
			type: 'ChangeBankBookBankAccount',
			fields: {
				BankAccount: { Bic: Nil, Iban: 'NL00 & 01', Skip: undefined },
				Code: 'ING',
				Default: true,
				Left: null,
				Number: 42,
			},
		});

		expect(requests[0]?.headers.get('SOAPAction')).toBe('"http://www.twinfield.com/BankBookService/Process"');
		expect(requests[0]?.body).toContain(
			'<Command xmlns="http://www.twinfield.com/" xmlns:i="http://www.w3.org/2001/XMLSchema-instance" ' +
				'xmlns:a="http://schemas.datacontract.org/2004/07/Twinfield.WebServices.BankBookService" ' +
				'i:type="a:ChangeBankBookBankAccount">' +
				'<a:BankAccount><a:Bic i:nil="true"/><a:Iban>NL00 &amp; 01</a:Iban></a:BankAccount>' +
				'<a:Code>ING</a:Code><a:Default>true</a:Default><a:Number>42</a:Number></Command>',
		);
	});

	it('refuses fields it cannot write, before the request', async () => {
		const { twinfield, requests } = client();
		const company = twinfield.company('1000');

		await expect(company.process('S', { type: 'X', fields: { Amount: 1.5 } })).rejects.toThrow(
			'Command & Query field "Amount" is 1.5: give whole numbers as number and decimals as string.',
		);
		await expect(company.process('S', { type: 'X', fields: { 'a b': 1 } })).rejects.toThrow(
			'Command & Query field name "a b" is not a valid element name.',
		);
		await expect(company.process('S', { type: '' })).rejects.toThrow(TypeError);
		expect(requests).toHaveLength(0);
	});

	it('needs a company', async () => {
		const { twinfield } = client();

		await expect(twinfield.query('PeriodService', { type: 'GetYears' }, 'GetYearsResult')).rejects.toThrow(
			CompanyError,
		);
		await expect(twinfield.process('PeriodService', { type: 'CreateYear' })).rejects.toThrow(CompanyError);
	});

	it('throws CommandQueryFaultError for a fault', async () => {
		const { twinfield } = client(xmlResponse(periodFault, { status: 500 }));

		await expect(
			twinfield.company('1000').query('PeriodService', { type: 'GetYears' }, 'GetYearsResult'),
		).rejects.toMatchObject({ constructor: CommandQueryFaultError, errorCode: 'YearNotFound' });
	});

	it('checks the result type and nil', async () => {
		const company = (...responses: Response[]) => client(...responses).twinfield.company('1000');

		await expect(company(resultResponse('Other', '')).query('S', { type: 'Q' }, 'GetYearsResult')).rejects.toThrow(
			'Expected query result of type "GetYearsResult", received "x:Other".',
		);
		await expect(
			company(
				xmlResponse(
					'<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>' +
						'<Result xmlns:i="http://www.w3.org/2001/XMLSchema-instance" i:nil="true"/></s:Body></s:Envelope>',
				),
			).query('S', { type: 'Q' }, 'R'),
		).rejects.toThrow('Query result is nil.');
		await expect(company(xmlResponse(periodProcess)).query('S', { type: 'Q' }, 'R')).rejects.toThrow(
			new UnexpectedResponseError('Expected a query <Result>, received an empty SOAP body.'),
		);
	});
});

describe('ResultReader', () => {
	async function read(content: string) {
		return client(resultResponse('R', content)).twinfield.company('1000').query('S', { type: 'Q' }, 'R');
	}

	it('reads values strictly, with the path in errors', async () => {
		const result = await read(
			'<x:S> text </x:S><x:Empty/><x:Nil xsi:nil="true"/><x:I>7</x:I><x:B>true</x:B>' +
				'<x:D>474.3600</x:D><x:W>202600045.0</x:W><x:A>4843.9600</x:A><x:Z>-000.0000</x:Z><x:Lead>-025.1800</x:Lead><x:T>2021-02-28T00:00:00</x:T>' +
				'<x:E>Active</x:E><x:Bad>4843.9650</x:Bad><x:BadDate>2021-02-30T00:00:00</x:BadDate>' +
				'<x:L><x:Item><x:N>1</x:N></x:Item><x:Item><x:N>2</x:N></x:Item></x:L><x:M><x:Item/><x:Other/></x:M>',
		);

		expect(result.string('S')).toBe('text');
		expect(result.nullableString('Empty')).toBeNull();
		expect(result.nullableString('Nil')).toBeNull();
		expect(result.nullableChild('Nil')).toBeNull();
		expect(result.nullableChild('Missing')).toBeNull();
		expect(result.int('I')).toBe(7);
		expect(result.bool('B')).toBe(true);
		expect(result.decimal('D')).toBe('474.3600');
		expect(result.wholeNumber('W')).toBe(202600045);
		expect(result.nullableWholeNumber('Nil')).toBeNull();
		expect(result.amount('A')).toBe('4843.96');
		expect(result.amount('I')).toBe('7.00');
		expect(result.amount('Z')).toBe('0.00');
		expect(result.amount('Lead')).toBe('-25.18');
		expect(result.nullableAmount('Nil')).toBeNull();
		expect(result.dateTime('T')).toBe('2021-02-28T00:00:00');
		expect(result.nullableDateTime('Nil')).toBeNull();
		expect(result.enum('E', ['Active', 'Hidden'] as const)).toBe('Active');
		expect(result.nullableEnum('Nil', ['Active'] as const)).toBeNull();
		expect(result.list('L', 'Item').map((item) => [item.path, item.int('N')])).toEqual([
			['R/L/Item[1]', 1],
			['R/L/Item[2]', 2],
		]);

		expect(() => result.child('Missing')).toThrow('R/Missing is missing.');
		expect(() => result.nullableString('Missing')).toThrow('R/Missing is missing.');
		expect(() => result.child('Nil')).toThrow('R/Nil is nil.');
		expect(() => result.int('S')).toThrow('R/S is not an integer: "text".');
		expect(() => result.bool('I')).toThrow('R/I is not a boolean: "7".');
		expect(() => result.wholeNumber('D')).toThrow('R/D is not a whole number: "474.3600".');
		expect(() => result.amount('Bad')).toThrow('R/Bad is not an amount with at most 2 decimals: "4843.9650".');
		expect(() => result.dateTime('BadDate')).toThrow('R/BadDate is not a date and time');
		expect(() => result.enum('E', ['Hidden'] as const)).toThrow('R/E is not one of Hidden: "Active".');
		expect(() => result.list('M', 'Item')).toThrow('R/M contains <Other>, expected <Item>.');
	});
});

describe('ResultReader.fromSoapPayload', () => {
	const envelope = (body: string): string =>
		'<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" ' +
		`xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><soap:Body>${body}</soap:Body></soap:Envelope>`;

	it('reads the payload in order and with nil', () => {
		const xml = envelope(
			'<GetRunsResponse xmlns="http://www.twinfield.com/"><a>1</a><b xsi:nil="true"/></GetRunsResponse>',
		);
		const reader = ResultReader.fromSoapPayload({ name: 'GetRunsResponse', value: '', xml });

		expect(reader.path).toBe('GetRunsResponse');
		expect(reader.int('a')).toBe(1);
		expect(reader.nullableChild('b')).toBeNull();
		expect(reader.isNil()).toBe(false);
	});

	it('throws when the payload is not there', () => {
		expect(() => ResultReader.fromSoapPayload({ name: 'X', value: '', xml: 'not xml' })).toThrow(
			new UnexpectedResponseError('The SOAP response is not valid XML.'),
		);
		expect(() => ResultReader.fromSoapPayload({ name: 'X', value: '', xml: envelope('<Y/>') })).toThrow(
			new UnexpectedResponseError('The SOAP response has no <X>.'),
		);
	});
});
