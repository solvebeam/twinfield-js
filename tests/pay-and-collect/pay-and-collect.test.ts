import authorize from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-authorize.xml?raw';
import authorizeError from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-authorize-error.xml?raw';
import createFiles from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-create-files.xml?raw';
import createRun from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-create-run.xml?raw';
import createRunAsync from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-create-run-async.xml?raw';
import createRunError from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-create-run-error.xml?raw';
import finish from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-finish.xml?raw';
import getRunInfo from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-get-run-info.xml?raw';
import getRuns from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-get-runs.xml?raw';
import getRunsEmpty from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-get-runs-empty.xml?raw';
import modify from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-modify.xml?raw';
import post from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-post.xml?raw';
import postAsync from '@solvebeam/twinfield-fixtures/soap/pay-and-collect-post-async.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	PayAndCollectError,
	type PayRun,
	payRunSummaryValue,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { payAndCollect: twinfield.company('1000').payAndCollect, requests, twinfield };
}

/** The SOAP body of a request, without the envelope. */
function body(request: { body: string } | undefined): string {
	return /<soap:Body>(.*)<\/soap:Body>/s.exec(request?.body ?? '')?.[1] ?? '';
}

async function payRun(): Promise<PayRun> {
	return client(xmlResponse(getRunInfo)).payAndCollect.get('SEPANLCT', 12);
}

/** A SOAP response of the pay and collect service. */
function soapResponse(payload: string): Response {
	return xmlResponse(
		'<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" ' +
			'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><soap:Body>' +
			payload +
			'</soap:Body></soap:Envelope>',
	);
}

const company = { organisation, code: '1000' };

describe('payAndCollect', () => {
	it('lists no runs', async () => {
		const { payAndCollect, requests } = client(xmlResponse(getRunsEmpty));

		expect(await payAndCollect.list()).toEqual([]);
		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/GetRuns');
		expect(requests[0]?.url).toBe('https://example.twinfield.com/webservices/payandcollect.asmx');
		expect(body(requests[0])).toBe('<GetRuns><office>1000</office></GetRuns>');
		expect(requests[0]?.body).toContain('<CompanyCode>1000</CompanyCode>');
	});

	it('lists runs', async () => {
		const { payAndCollect } = client(xmlResponse(getRuns));
		const [payment, directDebit] = await payAndCollect.list();

		expect(payment).toEqual({
			company,
			payType: 'SEPANLCT',
			id: 12,
			created: '2026-11-10T09:15:00',
			version: { touched: 2, modified: '2026-11-10T09:16:30.157', messages: [] },
			user: 'JDOE',
			runType: 'Payment',
			phase: 'Select',
			status: 'Done',
			bank: 'ING',
			payDate: '2026-11-12',
			period: { year: 2026, number: 11 },
			directRemove: false,
			customSettings: { PayCostNational: '0' },
		});
		expect(directDebit).toMatchObject({
			runType: 'DirectDebit',
			phase: 'Authorise',
			status: 'DoneWithErrors',
			directRemove: true,
			customSettings: {},
		});
	});

	it('gets a run with summaries', async () => {
		const { payAndCollect, requests } = client(xmlResponse(getRunInfo));
		const run = await payAndCollect.get('SEPANLCT', 12);

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/GetRunInfo');
		expect(body(requests[0])).toBe(
			'<GetRunInfo><office>1000</office><payType>SEPANLCT</payType><runId>12</runId></GetRunInfo>',
		);
		expect(run.id).toBe(12);
		expect(run.summaries).toHaveLength(2);

		const [summary, second] = run.summaries;

		expect(summary).toMatchObject({
			id: 1,
			relation: '2001',
			relationName: 'Example Supplier B.V.',
			relationBank: {
				ascription: 'Example Supplier B.V.',
				accountNumber: null,
				iban: 'NL02ABNA0123456789',
				internationalCode: 'ABNANL2A',
				country: 'NL',
			},
			currency: 'EUR',
			currencyName: 'Euro',
			reference: 'Invoices 123, 124',
			included: true,
		});
		expect(payRunSummaryValue(summary ?? fail())).toBe('6171.00');
		expect(summary?.details[1]).toEqual({
			id: 2,
			transaction: 'INK',
			transactionName: 'Inkoopfactuur',
			transactionNumber: 202600013,
			transactionLine: 1,
			invoiceNumber: '124',
			invoiceDate: '2026-10-15',
			invoiceDueDate: '2026-11-14',
			value: '121.00',
			originalValue: '121.00',
			baseValue: '121.00',
			originalBaseValue: '121.00',
			discountAmount: '2.42',
			included: true,
		});
		expect(second?.relationBank).toBeNull();
	});

	it('creates a run', async () => {
		const { payAndCollect, requests } = client(xmlResponse(createRun));
		const created = await payAndCollect.create({
			payType: 'SEPANLCT',
			payDate: '2026-11-12',
			period: '2026/11',
			method: 'SummariseAndDeduct',
			directRemove: false,
			bank: 'ING',
			dimensions: { from: '2000', to: '2999' },
			maxDueDate: '2026-11-30',
			invoiceNumber: '123',
			currency: 'EUR',
			discountDaysTolerance: 3,
			settings: { PayCostNational: '0' },
		});

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/CreateRun2');
		expect(body(requests[0])).toBe(
			'<CreateRun2><createRunRequest><Office>1000</Office><PayType>SEPANLCT</PayType>' +
				'<PayDate>2026-11-12T00:00:00</PayDate><Period>2026/11</Period><Method>SummariseAndDeduct</Method>' +
				'<DirectRemove>false</DirectRemove><BankCode>ING</BankCode><DimensionFrom>2000</DimensionFrom>' +
				'<DimensionTo>2999</DimensionTo><MaxDuedate>2026-11-30T00:00:00</MaxDuedate>' +
				'<InvoiceNumber>123</InvoiceNumber><Currency>EUR</Currency>' +
				'<DiscountDaysTolerance>3</DiscountDaysTolerance>' +
				'<CustomSettings><ArrayOfString><string>PayCostNational</string><string>0</string></ArrayOfString>' +
				'</CustomSettings></createRunRequest></CreateRun2>',
		);
		expect(created.run.id).toBe(12);
		expect(created.run.summaries).toHaveLength(2);
		expect(created.messages).toEqual([
			{
				type: 'Informational',
				text: '3 transacties geselecteerd, 1 overgeslagen.',
				code: 'UnknownTextualMessage',
				parameters: [],
			},
		]);
	});

	it('creates a run with only the required fields', async () => {
		const { payAndCollect, requests } = client(xmlResponse(createRun));

		await payAndCollect.create({
			payType: 'SEPANLDD',
			payDate: '2026-11-12',
			period: { year: 2026, number: 11 },
			collectionSchema: 'b2b',
		});

		expect(body(requests[0])).toContain(
			'<createRunRequest><Office>1000</Office><PayType>SEPANLDD</PayType><PayDate>2026-11-12T00:00:00</PayDate>' +
				'<Period>2026/11</Period><DiscountDaysTolerance>0</DiscountDaysTolerance><CustomSettings><ArrayOfString>' +
				'<string>SEPANLDDcollectionschema</string><string>1</string></ArrayOfString></CustomSettings>' +
				'</createRunRequest>',
		);
	});

	it('refuses an invalid run before sending', async () => {
		const { payAndCollect, requests } = client();
		const input = { payType: 'SEPANLCT', payDate: '2026-11-12', period: '2026/11' };

		await expect(payAndCollect.create({ ...input, payType: '' })).rejects.toThrow('Pay type must not be empty.');
		await expect(payAndCollect.create({ ...input, payDate: '12-11-2026' })).rejects.toThrow('yyyy-mm-dd');
		await expect(payAndCollect.create({ ...input, period: '2026-11' })).rejects.toThrow(RangeError);
		await expect(payAndCollect.create({ ...input, bank: '' })).rejects.toThrow('Bank must not be empty.');
		await expect(payAndCollect.create({ ...input, dimensions: { from: '2000', to: '' } })).rejects.toThrow(
			'Dimension to',
		);
		await expect(payAndCollect.createAsync({ ...input, discountDaysTolerance: -1 })).rejects.toThrow(RangeError);
		await expect(payAndCollect.create({ ...input, settings: { '': '1' } })).rejects.toThrow('Setting name');
		await expect(
			payAndCollect.create({ ...input, collectionSchema: 'core', settings: { SEPANLDDcollectionschema: '1' } }),
		).rejects.toThrow('differ');
		await expect(payAndCollect.get('', 1)).rejects.toThrow(TypeError);
		await expect(payAndCollect.get('SEPANLCT', 0)).rejects.toThrow(RangeError);
		expect(requests).toEqual([]);
	});

	it('throws when creating fails', async () => {
		const { payAndCollect } = client(xmlResponse(createRunError));
		const error = await payAndCollect
			.create({ payType: 'SEPANLCT', payDate: '2026-11-12', period: '2026/11' })
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(PayAndCollectError);
		expect(error).toMatchObject({
			operation: 'CreateRun2',
			message: 'CreateRun2: Er zijn geen transacties geselecteerd.',
			messages: [{ code: 'UnknownTextualMessage', parameters: [] }],
		});
	});

	it('starts creating a run asynchronously', async () => {
		const { payAndCollect, requests } = client(xmlResponse(createRunAsync));

		expect(await payAndCollect.createAsync({ payType: 'SEPANLCT', payDate: '2026-11-12', period: '2026/11' })).toEqual(
			[],
		);
		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/CreateRunAsync');
		expect(body(requests[0])).toContain('<CreateRunAsync><createRunAsyncRequest><Office>1000</Office>');
	});

	it('modifies a run', async () => {
		const run = await payRun();
		const { payAndCollect, requests } = client(xmlResponse(modify));
		const version = await payAndCollect.modify(run, {
			summaries: [
				{ id: 2, included: false },
				{
					id: 1,
					details: [
						{ id: 1, value: '6000', discountAmount: '10.5' },
						{ id: 2, included: false },
					],
				},
			],
		});

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Modify');
		expect(body(requests[0])).toBe(
			'<Modify><office>1000</office><payType>SEPANLCT</payType><runId>12</runId><touched>2</touched>' +
				'<modified>2026-11-10T09:16:30.157</modified><newSummaries>' +
				'<SummarySettings><Relation>2001</Relation><Currency>EUR</Currency><Id>1</Id>' +
				'<Included>true</Included><Details>' +
				'<DetailSettings><Id>1</Id><Value>6000.00</Value><Included>true</Included>' +
				'<DiscountAmount>10.50</DiscountAmount></DetailSettings>' +
				'<DetailSettings><Id>2</Id><Value>121.00</Value><Included>false</Included>' +
				'<DiscountAmount>2.42</DiscountAmount></DetailSettings>' +
				'</Details></SummarySettings>' +
				'<SummarySettings><Relation>2005</Relation><Currency>EUR</Currency><Id>2</Id>' +
				'<Included>false</Included><Details>' +
				'<DetailSettings><Id>1</Id><Value>111.74</Value><Included>true</Included>' +
				'<DiscountAmount>0.00</DiscountAmount></DetailSettings>' +
				'</Details></SummarySettings></newSummaries></Modify>',
		);
		expect(version).toEqual({ touched: 3, modified: '2026-11-10T09:20:00.5', messages: [] });
	});

	it('refuses an invalid modification', async () => {
		const run = await payRun();
		const { payAndCollect, requests } = client();
		const cases: [Parameters<typeof payAndCollect.modify>[1], string | ErrorConstructor][] = [
			[{ summaries: [{ id: 3, included: false }] }, 'Pay run 12 has no summary 3.'],
			[{ summaries: [{ id: 1, details: [{ id: 3, included: false }] }] }, 'Summary 1 of pay run 12 has no detail 3.'],
			[{ summaries: [{ id: 1, details: [{ id: 1, value: '0' }] }] }, 'must not be zero'],
			[{ summaries: [{ id: 1, details: [{ id: 2, value: '121.01' }] }] }, 'more than the original value 121.00'],
			[{ summaries: [{ id: 1, details: [{ id: 2, value: '-121.01' }] }] }, 'more than the original value'],
			[{ summaries: [{ id: 1, details: [{ id: 2, discountAmount: '-1' }] }] }, 'must not be negative'],
			[{ summaries: [{ id: 1, details: [{ id: 2, value: '1,50' }] }] }, TypeError],
			[{ summaries: [{ id: 1 }, { id: 1 }] }, 'Summary 1 is modified twice'],
			[{ summaries: [{ id: 1, details: [{ id: 2 }, { id: 2 }] }] }, 'Detail 2 of summary 1 is modified twice.'],
		];

		for (const [modification, expected] of cases) {
			await expect(payAndCollect.modify(run, modification)).rejects.toThrow(expected);
		}

		expect(requests).toEqual([]);
	});

	it('authorises with the version of the modification', async () => {
		const run = await payRun();
		const { payAndCollect, requests } = client(xmlResponse(authorize));
		const version = await payAndCollect.authorise(run, { touched: 3, modified: '2026-11-10T09:20:00.5' });

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Authorize');
		expect(body(requests[0])).toBe(
			'<Authorize><office>1000</office><payType>SEPANLCT</payType><runId>12</runId><touched>3</touched>' +
				'<modified>2026-11-10T09:20:00.5</modified></Authorize>',
		);
		expect(version.touched).toBe(3);
	});

	it('throws when authorising fails', async () => {
		const run = await payRun();
		const { payAndCollect } = client(xmlResponse(authorizeError));
		const error = await payAndCollect.authorise(run).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(PayAndCollectError);
		expect(error).toMatchObject({
			operation: 'Authorize',
			message: 'Authorize: De betaalrun is gewijzigd door een andere gebruiker. (and 1 more errors)',
		});
		expect((error as PayAndCollectError).messages).toHaveLength(2);
	});

	it('posts and returns the warnings', async () => {
		const run = await payRun();
		const { payAndCollect, requests } = client(xmlResponse(post));
		const version = await payAndCollect.post(run);

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Post');
		expect(body(requests[0])).toContain(
			'<Post><office>1000</office><payType>SEPANLCT</payType><runId>12</runId><touched>2</touched>',
		);
		expect(version.touched).toBe(3);
		expect(version.messages).toEqual([
			{
				type: 'Warning',
				text: 'Betaling 2 is geboekt met een afwijkend bedrag.',
				code: 'UnknownTextualMessage',
				parameters: [],
			},
		]);
	});

	it('starts posting asynchronously', async () => {
		const run = await payRun();
		const { payAndCollect, requests } = client(xmlResponse(postAsync));

		expect((await payAndCollect.postAsync(run)).touched).toBe(3);
		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/PostAsync');
	});

	it('creates files', async () => {
		const run = await payRun();
		const { payAndCollect, requests } = client(xmlResponse(createFiles));
		const files = await payAndCollect.createFiles(run, undefined, { FileType: 'production' });

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/CreateFiles');
		expect(body(requests[0])).toContain(
			'<modified>2026-11-10T09:16:30.157</modified><exportSettings><ArrayOfString><string>FileType</string>' +
				'<string>production</string></ArrayOfString></exportSettings></CreateFiles>',
		);
		expect(files.files.map((file) => new TextDecoder().decode(file))).toEqual([
			'<?xml version="1.0"?><Document>1</Document>',
			'<?xml version="1.0"?><Document>2</Document>',
		]);
		expect(files.version.touched).toBe(3);
	});

	it('creates no files, and refuses a file that is not base64', async () => {
		const { payAndCollect } = client(
			soapResponse(
				'<CreateFilesResponse xmlns="http://www.twinfield.com/"><touched>3</touched>' +
					'<modified>2026-11-10T09:20:00.5</modified></CreateFilesResponse>',
			),
			soapResponse(
				'<CreateFilesResponse xmlns="http://www.twinfield.com/"><touched>3</touched>' +
					'<modified>2026-11-10T09:20:00.5</modified><payFiles><base64Binary>not base64!</base64Binary></payFiles>' +
					'</CreateFilesResponse>',
			),
		);
		const run = { payType: 'SEPANLCT', id: 12, version: { touched: 2, modified: '2026-11-10T09:16:30.157' } };

		expect((await payAndCollect.createFiles(run)).files).toEqual([]);
		await expect(payAndCollect.createFiles(run)).rejects.toThrow(
			new UnexpectedResponseError('CreateFilesResponse/payFiles/base64Binary[1] is not a base64 encoded file.'),
		);
	});

	it('finishes', async () => {
		const run = await payRun();
		const { payAndCollect, requests } = client(xmlResponse(finish));

		expect(await payAndCollect.finish(run)).toEqual([]);
		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Finish');
		expect(body(requests[0])).toBe(
			'<Finish><office>1000</office><payRunCode>SEPANLCT</payRunCode><runId>12</runId><touched>2</touched>' +
				'<modified>2026-11-10T09:16:30.157</modified></Finish>',
		);
	});

	it('needs a version', async () => {
		const { payAndCollect, requests } = client();

		await expect(payAndCollect.finish({ payType: 'SEPANLCT', id: 12 })).rejects.toThrow('has no version');
		await expect(payAndCollect.post({ payType: 'SEPANLCT', id: 12 }, { touched: -1, modified: 'x' })).rejects.toThrow(
			RangeError,
		);
		await expect(payAndCollect.post({ payType: 'SEPANLCT', id: 12 }, { touched: 1, modified: '' })).rejects.toThrow(
			TypeError,
		);
		expect(requests).toEqual([]);
	});

	it('reads message parameters and nil', async () => {
		const { payAndCollect } = client(
			soapResponse(
				'<FinishResponse xmlns="http://www.twinfield.com/"><FinishResult><MessageOfFinishResult>' +
					'<Type>Informational</Type><Text>Klaar.</Text><Code>UnknownTextualMessage</Code>' +
					'<Parameters><string>a</string><string xsi:nil="true"/></Parameters>' +
					'</MessageOfFinishResult></FinishResult></FinishResponse>',
			),
		);

		expect(await payAndCollect.finish({ payType: 'SEPANLCT', id: 12 }, { touched: 2, modified: 'x' })).toEqual([
			{ type: 'Informational', text: 'Klaar.', code: 'UnknownTextualMessage', parameters: ['a', null] },
		]);
	});

	it('throws on an unexpected response', async () => {
		const run = await payRun();
		const { payAndCollect } = client(xmlResponse(authorize));

		await expect(payAndCollect.finish(run)).rejects.toThrow(
			new UnexpectedResponseError('Expected <FinishResponse>, got <AuthorizeResponse>.'),
		);
	});

	it('throws on unexpected run data', async () => {
		const run = (settings: string): Response =>
			soapResponse(
				'<GetRunsResponse xmlns="http://www.twinfield.com/"><GetRunsResult><PayOverview><Office>1000</Office>' +
					'<PayType>SEPANLCT</PayType><Id>12</Id><Created>2026-11-10T09:15:00</Created>' +
					'<Modified>2026-11-10T09:16:30</Modified><Touched>2</Touched><User>JDOE</User>' +
					'<RunType>Payment</RunType><Phase>Select</Phase><Status>Done</Status><Bank>ING</Bank>' +
					`<PayDate>2026-11-12T00:00:00</PayDate><Year>2026</Year><Period>11</Period>` +
					`<DirectRemove>false</DirectRemove>${settings}</PayOverview></GetRunsResult></GetRunsResponse>`,
			);
		const cases: [Response, string][] = [
			[
				run('<CustomSettings><ArrayOfString><string>a</string></ArrayOfString></CustomSettings>'),
				'PayOverview[1]/CustomSettings/ArrayOfString[1] has 1 values, expected a name and a value.',
			],
			[
				run('<CustomSettings><ArrayOfString><int>1</int></ArrayOfString></CustomSettings>'),
				'contains <int>, expected <string>.',
			],
			[
				soapResponse(
					'<GetRunsResponse xmlns="http://www.twinfield.com/"><GetRunsResult><PayOverview><Office>1000</Office>' +
						'<PayType></PayType></PayOverview></GetRunsResult></GetRunsResponse>',
				),
				'GetRunsResponse/GetRunsResult/PayOverview[1]/PayType is empty.',
			],
		];

		for (const [response, message] of cases) {
			const { payAndCollect } = client(response);

			await expect(payAndCollect.list()).rejects.toThrow(message);
		}
	});

	it('throws on a run of another company', async () => {
		const { fetch } = mockFetch(xmlResponse(getRuns));
		const payAndCollect = new Twinfield({ tokens: staticTokens(), fetch }).company('2000').payAndCollect;

		await expect(payAndCollect.list()).rejects.toThrow(
			new UnexpectedResponseError(
				'GetRunsResponse/GetRunsResult/PayOverview[1]/Office is "1000", expected the company of the request "2000".',
			),
		);
	});

	it('needs a company', async () => {
		const { twinfield } = client();

		await expect(twinfield.payAndCollect.list()).rejects.toThrow(CompanyError);
	});
});

function fail(): never {
	throw new Error('Unexpected undefined.');
}
