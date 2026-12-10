import finderInvoiceTypes from '@solvebeam/twinfield-fixtures/soap/finder-invoice-types.xml?raw';
import calculate from '@solvebeam/twinfield-fixtures/soap/sales-invoice-calculate.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/sales-invoice-not-found.xml?raw';
import readConcept from '@solvebeam/twinfield-fixtures/soap/sales-invoice-read-concept.xml?raw';
import readFinal from '@solvebeam/twinfield-fixtures/soap/sales-invoice-read-final.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/sales-invoice-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/sales-invoice-save-error.xml?raw';
import saveFinal from '@solvebeam/twinfield-fixtures/soap/sales-invoice-save-final.xml?raw';
import salesTransactionRead from '@solvebeam/twinfield-fixtures/soap/sales-transaction-read.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	isOneOffLine,
	ProcessXmlError,
	type SalesInvoiceInput,
	SalesInvoiceNotFoundError,
	salesInvoiceInput,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { invoices: twinfield.company('1000').salesInvoices, requests };
}

/** The `<salesinvoice>` request of a calculation, which does not need a response that fits. */
async function request(input: SalesInvoiceInput): Promise<string> {
	const { invoices, requests } = client(xmlResponse(calculate));

	await invoices.calculate(input);

	return processXmlRequest(requests[0]?.body).replace(' calculateonly="true"', '');
}

/** The first `<line>` of the request. */
async function lineRequest(input: SalesInvoiceInput): Promise<string> {
	return /<line id="\d+">.*?<\/line>/.exec(await request(input))?.[0] ?? '';
}

const company = { organisation, code: '1000' };

const ARTICLE_510: SalesInvoiceInput = { invoiceType: 'FACTUUR', customer: '1000', lines: [{ article: '510' }] };

describe('salesInvoices', () => {
	it('reads a concept invoice', async () => {
		const { invoices, requests } = client(xmlResponse(readConcept));

		const invoice = await invoices.get('FACTUUR', 12);

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<read><type>salesinvoice</type><office>1000</office><code>FACTUUR</code>' +
				'<invoicenumber>12</invoicenumber></read>',
		);
		expect(invoice).toEqual({
			company,
			invoiceType: 'FACTUUR',
			invoiceNumber: 12,
			invoiceDate: '2026-11-03',
			dueDate: '2026-12-03',
			performanceDate: null,
			bank: 'BNK',
			customer: '1000',
			period: { year: 2026, number: 11 },
			currency: 'EUR',
			status: 'concept',
			paymentMethod: 'bank',
			invoiceAddressNumber: 1,
			deliveryAddressNumber: 1,
			headerText: null,
			footerText: null,
			lines: [
				{
					id: 1,
					article: '1',
					subArticle: '1',
					quantity: '1',
					units: 1,
					unitPriceExcl: '125.00',
					unitPriceInc: null,
					vatCode: 'VH',
					allowDiscountOrPremium: true,
					description: 'Monthly fee as agreed',
					performance: null,
					freeText1: null,
					freeText2: null,
					freeText3: null,
					dim1: { code: '8000', type: null, name: null },
					valueExcl: '125.00',
					vatValue: '26.25',
					valueInc: '151.25',
				},
			],
			totals: { valueExcl: '125.00', valueInc: '151.25', vat: '26.25' },
			vatLines: [{ vatCode: 'VH', vatName: 'BTW 21%', vatValue: '26.25', performance: null }],
			transaction: null,
		});
		expect(isOneOffLine(invoice.lines[0] ?? { article: '' })).toBe(false);
	});

	it('reads a final invoice with its transaction', async () => {
		const invoice = await client(xmlResponse(readFinal)).invoices.get('FACTUUR', 5);

		expect(invoice).toMatchObject({
			status: 'final',
			paymentMethod: 'cash',
			transaction: { dayBook: 'VRK', number: 202600012 },
			totals: { valueInc: '181.50' },
		});
		expect(invoice.lines).toHaveLength(2);
	});

	it('reads the other payment methods', async () => {
		const read = async (method: string) =>
			(
				await client(
					xmlResponse(readConcept.replace('&lt;paymentmethod&gt;bank', `&lt;paymentmethod&gt;${method}`)),
				).invoices.get('FACTUUR', 12)
			).paymentMethod;

		expect(await read('da')).toBe('documentsAgainstAcceptance');
		expect(await read('cashondelivery')).toBe('cashOnDelivery');
	});

	it('throws not found, and finds undefined', async () => {
		const error = await client(xmlResponse(notFound))
			.invoices.get('FACTUUR', 999999999)
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(SalesInvoiceNotFoundError);
		expect(error).toMatchObject({
			invoiceType: 'FACTUUR',
			invoiceNumber: 999999999,
			reason: 'Factuur 999999999 van type FACTUUR bestaat niet.',
			message: 'Sales invoice FACTUUR 999999999 not found: Factuur 999999999 van type FACTUUR bestaat niet.',
		});
		expect(await client(xmlResponse(notFound)).invoices.find('FACTUUR', 999999999)).toBeUndefined();
		expect((await client(xmlResponse(readConcept)).invoices.find('FACTUUR', 12))?.invoiceNumber).toBe(12);
	});

	it('refuses an invoice number that is not a whole number of 1 or more', async () => {
		const { invoices, requests } = client();

		await expect(invoices.get('FACTUUR', 0)).rejects.toThrow(
			'Sales invoice number must be a whole number of 1 or more, 0 given.',
		);
		await expect(invoices.find('FACTUUR', 1.5)).rejects.toThrow(RangeError);
		await expect(invoices.finalize('FACTUUR', Number.NaN)).rejects.toThrow(RangeError);
		expect(requests).toHaveLength(0);
	});

	it('passes on other refusals from get and find', async () => {
		await expect(client(xmlResponse(saveError)).invoices.get('FACTUUR', 12)).rejects.toBeInstanceOf(ProcessXmlError);
		await expect(client(xmlResponse(saveError)).invoices.find('FACTUUR', 12)).rejects.toBeInstanceOf(ProcessXmlError);
	});

	it.each([
		[
			'a final invoice without transaction',
			readFinal.replace(/&lt;financials&gt;.*?&lt;\/financials&gt;/, ''),
			'Sales invoice FACTUUR 5 is final without a sales transaction: only a final invoice has one.',
		],
		['an unknown status', readConcept.replace('&gt;concept&lt;', '&gt;archived&lt;'), 'status'],
		[
			'a line without price',
			readConcept.replace('&lt;unitspriceexcl&gt;125.00&lt;/unitspriceexcl&gt;', ''),
			'must have a unit price excluding or including VAT, not both or none.',
		],
		['an invalid quantity', readConcept.replace('&lt;quantity&gt;1&lt;', '&lt;quantity&gt;1,5&lt;'), 'quantity'],
		['an invalid period', readConcept.replace('2026/11', '2026-11'), 'a period yyyy/pp'],
		['invoice number 0', readConcept.replace('&gt;12&lt;/invoicenumber', '&gt;0&lt;/invoicenumber'), 'invoicenumber'],
		['no lines', readConcept.replace(/&lt;lines&gt;.*&lt;\/lines&gt;/, '&lt;lines/&gt;'), 'lines has no <line>.'],
	])('throws on %s', async (_name, xml, message) => {
		const error = await client(xmlResponse(xml))
			.invoices.get('FACTUUR', 12)
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(UnexpectedResponseError);
		expect((error as Error).message).toContain(message);
	});

	it('creates an invoice and returns the saved one', async () => {
		const { invoices, requests } = client(xmlResponse(save));

		const invoice = await invoices.create({
			invoiceType: 'FACTUUR',
			customer: '1000',
			paymentMethod: 'bank',
			lines: [{ article: '510', quantity: '2', subArticle: '501.01' }],
		});

		expect(requests).toHaveLength(1);
		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<salesinvoice><header><office>1000</office><invoicetype>FACTUUR</invoicetype><customer>1000</customer>' +
				'<status>concept</status><paymentmethod>bank</paymentmethod></header><lines><line id="1">' +
				'<article>510</article><subarticle>501.01</subarticle><quantity>2</quantity></line></lines></salesinvoice>',
		);
		expect(invoice.invoiceNumber).toBe(13);
		expect(invoice.lines[0]).toMatchObject({ quantity: '2.00', dim1: { name: 'Omzet' } });
		expect(invoice.totals.valueInc).toBe('101.57');
	});

	it('refuses to create an input with a number', async () => {
		const { invoices, requests } = client();

		await expect(invoices.create({ ...ARTICLE_510, invoiceNumber: 12 })).rejects.toThrow('use update()');
		expect(requests).toHaveLength(0);
	});

	it('throws the refusal of Twinfield', async () => {
		const error = await client(xmlResponse(saveError))
			.invoices.create({ ...ARTICLE_510, customer: '9999' })
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as ProcessXmlError).result.errors().map((item) => item.text)).toEqual([
			'Debiteur 9999 bestaat niet.',
		]);
	});

	it('updates a concept invoice: reads once and keeps the lines', async () => {
		const { invoices, requests } = client(xmlResponse(readConcept), xmlResponse(save));

		await invoices.update('FACTUUR', 12, { footerText: 'Thank you!' });

		expect(requests).toHaveLength(2);
		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<salesinvoice><header><office>1000</office><invoicetype>FACTUUR</invoicetype>' +
				'<invoicedate>20261103</invoicedate><duedate>20261203</duedate><bank>BNK</bank>' +
				'<customer>1000</customer><period>2026/11</period><currency>EUR</currency>' +
				'<invoicenumber>12</invoicenumber><status>concept</status><paymentmethod>bank</paymentmethod>' +
				'<invoiceaddressnumber>1</invoiceaddressnumber><deliveraddressnumber>1</deliveraddressnumber>' +
				'<footertext>Thank you!</footertext></header><lines><line id="1"><article>1</article>' +
				'<subarticle>1</subarticle><quantity>1</quantity><units>1</units><unitspriceexcl>125.00</unitspriceexcl>' +
				'<vatcode>VH</vatcode><allowdiscountorpremium>true</allowdiscountorpremium></line></lines></salesinvoice>',
		);
	});

	it('refuses to update a final invoice', async () => {
		const { invoices, requests } = client(xmlResponse(readFinal));

		await expect(invoices.update('FACTUUR', 5, { footerText: 'x' })).rejects.toThrow(
			new TypeError('Sales invoice FACTUUR 5 is final: only concept invoices can be changed.'),
		);
		expect(requests).toHaveLength(1);
	});

	it('calculates without saving', async () => {
		const { invoices, requests } = client(xmlResponse(calculate));

		const calculation = await invoices.calculate({
			invoiceType: 'FACTUUR',
			customer: '1000',
			lines: [{ article: '510', quantity: 2, subArticle: '501.01' }],
		});

		expect(processXmlRequest(requests[0]?.body)).toMatch(/^<salesinvoice calculateonly="true">/);
		expect(calculation.totals).toEqual({ valueExcl: '83.94', valueInc: '101.57', vat: '17.63' });
		expect(calculation.lines[0]?.valueInc).toBe('101.57');
		expect(calculation.vatLines).toEqual([{ vatCode: 'VH', vatName: 'VH', vatValue: '17.63', performance: null }]);
	});

	it('finalizes a concept invoice', async () => {
		const { invoices, requests } = client(xmlResponse(readConcept), xmlResponse(saveFinal));

		const invoice = await invoices.finalize('FACTUUR', 12);
		const body = processXmlRequest(requests[1]?.body);

		expect(body).toContain('<invoicenumber>12</invoicenumber><status>final</status>');
		expect(invoice.status).toBe('final');
		expect(invoice.transaction?.number).toBe(202600013);
		await expect(client(xmlResponse(readFinal)).invoices.finalize('FACTUUR', 5)).rejects.toThrow(TypeError);
	});

	it('reads the booked sales transaction', async () => {
		const { invoices, requests } = client(xmlResponse(readFinal), xmlResponse(salesTransactionRead));

		const transaction = await invoices.salesTransaction(await invoices.get('FACTUUR', 5));

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<read><type>transaction</type><office>1000</office><code>VRK</code><number>202600012</number></read>',
		);
		expect(transaction.number).toBe(202600012);
	});

	it('has no sales transaction for a concept invoice', async () => {
		const { invoices } = client(xmlResponse(readConcept));
		const invoice = await invoices.get('FACTUUR', 12);

		await expect(invoices.salesTransaction(invoice)).rejects.toThrow('only a final invoice has a sales transaction');
	});

	it('searches invoice types', async () => {
		const { invoices, requests } = client(xmlResponse(finderInvoiceTypes));

		const page = await invoices.invoiceTypes().get();

		expect(requests[0]?.url).toBe('https://example.twinfield.com/webservices/finder.asmx');
		expect(requests[0]?.body).toContain('<type>INV</type>');
		expect(page.items).toEqual([
			{ company, code: 'FACTUUR', name: 'Factuur' },
			{ company, code: 'UREN', name: 'Uren factuur' },
		]);
	});

	it('needs a company', async () => {
		const invoices = new Twinfield({ tokens: staticTokens(), fetch: mockFetch().fetch }).salesInvoices;

		await expect(invoices.get('FACTUUR', 1)).rejects.toBeInstanceOf(CompanyError);
	});
});

describe('sales invoice input', () => {
	it('writes all header fields in the documented order', async () => {
		expect(
			await request({
				invoiceType: 'FACTUUR',
				customer: '1000',
				invoiceDate: '2026-11-09T14:30:00',
				dueDate: '2026-12-09',
				performanceDate: '2026-11-01',
				bank: 'BNK',
				period: '2026/11',
				periodRaiseWarning: false,
				currency: 'EUR',
				paymentMethod: 'documentsAgainstAcceptance',
				invoiceAddressNumber: 1,
				deliveryAddressNumber: 2,
				headerText: 'Dear customer,',
				footerText: 'Thank you!',
				status: 'final',
				raiseWarning: false,
				lines: [{ article: '510' }],
			}),
		).toBe(
			'<salesinvoice raisewarning="false"><header><office>1000</office><invoicetype>FACTUUR</invoicetype>' +
				'<invoicedate>20261109</invoicedate><duedate>20261209</duedate>' +
				'<performancedate>20261101</performancedate>' +
				'<bank>BNK</bank><customer>1000</customer><period raisewarning="false">2026/11</period>' +
				'<currency>EUR</currency><status>final</status><paymentmethod>da</paymentmethod>' +
				'<invoiceaddressnumber>1</invoiceaddressnumber><deliveraddressnumber>2</deliveraddressnumber>' +
				'<headertext>Dear customer,</headertext><footertext>Thank you!</footertext></header>' +
				'<lines><line id="1"><article>510</article><quantity>1</quantity></line></lines></salesinvoice>',
		);
	});

	it('writes all line fields', async () => {
		expect(
			await lineRequest({
				...ARTICLE_510,
				lines: [
					{
						article: '0',
						description: 'Consultancy November',
						quantity: '1.5',
						units: 1,
						unitPriceExcl: '950',
						vatCode: 'VH',
						allowDiscountOrPremium: false,
						performance: { type: 'services', date: '2026-11-03' },
						freeText1: 'Order 778',
						freeText3: 'Project X',
						dim1: '8020',
					},
				],
			}),
		).toBe(
			'<line id="1"><article>0</article><quantity>1.5</quantity><units>1</units>' +
				'<unitspriceexcl>950.00</unitspriceexcl><vatcode>VH</vatcode>' +
				'<allowdiscountorpremium>false</allowdiscountorpremium>' +
				'<description>Consultancy November</description>' +
				'<performancedate>20261103</performancedate><performancetype>services</performancetype>' +
				'<freetext1>Order 778</freetext1><freetext3>Project X</freetext3><dim1>8020</dim1></line>',
		);
	});

	it('gives new lines the IDs after the existing lines', async () => {
		const body = await request({
			...ARTICLE_510,
			lines: [
				{ article: '1', id: 3 },
				{ article: '2' },
				{ article: '3', id: 1 },
				{ article: '4', unitPriceInc: '12.1' },
			],
		});

		expect(body).toMatch(
			/<line id="3"><article>1<\/article>.*<line id="4"><article>2<\/article>.*<line id="1"><article>3<\/article>.*<line id="5"><article>4<\/article><quantity>1<\/quantity><unitspriceinc>12.10<\/unitspriceinc>/,
		);
	});

	it('keeps the description and account of a one-off line, and replaces all lines on update', async () => {
		const xml = readConcept.replace('&lt;article&gt;1&lt;', '&lt;article&gt;0&lt;');
		const { invoices, requests } = client(xmlResponse(xml), xmlResponse(xml), xmlResponse(save));
		const invoice = await invoices.get('FACTUUR', 12);

		expect(isOneOffLine(invoice.lines[0] ?? { article: '' })).toBe(true);
		expect(salesInvoiceInput(invoice).lines[0]).toMatchObject({
			article: '0',
			description: 'Monthly fee as agreed',
			dim1: '8000',
		});

		await invoices.update('FACTUUR', 12, { lines: [{ article: '510' }] });

		expect(processXmlRequest(requests[2]?.body)).toContain('<lines><line id="1"><article>510</article>');
	});

	it.each<[string, SalesInvoiceInput, ErrorConstructor, string]>([
		['no lines', { ...ARTICLE_510, lines: [] }, TypeError, 'A sales invoice needs at least one line.'],
		['an invalid invoice type', { ...ARTICLE_510, invoiceType: 'factuur' }, TypeError, 'factuur'],
		['an invalid bank', { ...ARTICLE_510, bank: 'b n k' }, TypeError, 'b n k'],
		['status default', { ...ARTICLE_510, status: 'default' as 'concept' }, TypeError, 'status default'],
		['address number 0', { ...ARTICLE_510, invoiceAddressNumber: 0 }, RangeError, 'invoice address number'],
		['an invalid date', { ...ARTICLE_510, dueDate: '09-12-2026' }, TypeError, 'Due date'],
		[
			'a description for an article',
			{ ...ARTICLE_510, lines: [{ article: '510', description: 'Trousers' }] },
			TypeError,
			'only allowed for the one-off item 0 or -',
		],
		[
			'a long description',
			{ ...ARTICLE_510, lines: [{ article: '0', description: 'x'.repeat(111) }] },
			TypeError,
			'description',
		],
		[
			'a long free text',
			{ ...ARTICLE_510, lines: [{ article: '510', freeText2: 'x'.repeat(37) }] },
			TypeError,
			'free text 2',
		],
		['an invalid quantity', { ...ARTICLE_510, lines: [{ article: '510', quantity: '1,5' }] }, TypeError, '1,5'],
		[
			'a price with three decimals',
			{ ...ARTICLE_510, lines: [{ article: '510', unitPriceExcl: '1.005' }] },
			TypeError,
			'1.005',
		],
		[
			'both prices',
			{ ...ARTICLE_510, lines: [{ article: '510', unitPriceExcl: '1', unitPriceInc: '1.21' }] },
			TypeError,
			'not both',
		],
		[
			'a performance date for goods',
			{ ...ARTICLE_510, lines: [{ article: '510', performance: { type: 'goods', date: '2026-11-01' } }] },
			TypeError,
			'only allowed for services',
		],
		['an empty article', { ...ARTICLE_510, lines: [{ article: '' }] }, TypeError, 'article must be 1 to 16'],
		[
			'a long sub-article',
			{ ...ARTICLE_510, lines: [{ article: '510', subArticle: 'A'.repeat(17) }] },
			TypeError,
			'sub-article',
		],
		['line id 0', { ...ARTICLE_510, lines: [{ article: '510', id: 0 }] }, RangeError, 'line id'],
		['units 0', { ...ARTICLE_510, lines: [{ article: '510', units: 0 }] }, RangeError, 'line units'],
		['an invalid VAT code', { ...ARTICLE_510, lines: [{ article: '510', vatCode: 'v h' }] }, TypeError, 'v h'],
		['an invalid dim1', { ...ARTICLE_510, lines: [{ article: '0', dim1: '80 20' }] }, TypeError, '80 20'],
	])('refuses %s without sending', async (_name, input, ErrorClass, message) => {
		const { invoices, requests } = client();

		const error = await invoices.calculate(input).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ErrorClass);
		expect((error as Error).message).toContain(message);
		expect(requests).toHaveLength(0);
	});

	it('accepts a negative quantity', async () => {
		expect(await lineRequest({ ...ARTICLE_510, lines: [{ article: '510', quantity: -2 }] })).toContain(
			'<quantity>-2</quantity>',
		);
	});
});
