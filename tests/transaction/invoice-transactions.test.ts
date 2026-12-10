import finderOpenInvoices from '@solvebeam/twinfield-fixtures/soap/finder-open-invoices.xml?raw';
import purchaseChangePayStatus from '@solvebeam/twinfield-fixtures/soap/purchase-transaction-change-pay-status.xml?raw';
import purchaseDelete from '@solvebeam/twinfield-fixtures/soap/purchase-transaction-delete.xml?raw';
import purchasePost from '@solvebeam/twinfield-fixtures/soap/purchase-transaction-post.xml?raw';
import purchaseRead from '@solvebeam/twinfield-fixtures/soap/purchase-transaction-read.xml?raw';
import purchaseCreditNote from '@solvebeam/twinfield-fixtures/soap/purchase-transaction-read-credit-note.xml?raw';
import purchaseSave from '@solvebeam/twinfield-fixtures/soap/purchase-transaction-save.xml?raw';
import purchaseSaveMany from '@solvebeam/twinfield-fixtures/soap/purchase-transaction-save-many-partial.xml?raw';
import salesChangePayStatus from '@solvebeam/twinfield-fixtures/soap/sales-transaction-change-pay-status.xml?raw';
import salesDelete from '@solvebeam/twinfield-fixtures/soap/sales-transaction-delete.xml?raw';
import salesPost from '@solvebeam/twinfield-fixtures/soap/sales-transaction-post.xml?raw';
import salesRead from '@solvebeam/twinfield-fixtures/soap/sales-transaction-read.xml?raw';
import salesCreditNote from '@solvebeam/twinfield-fixtures/soap/sales-transaction-read-credit-note.xml?raw';
import salesSave from '@solvebeam/twinfield-fixtures/soap/sales-transaction-save.xml?raw';
import salesSaveMany from '@solvebeam/twinfield-fixtures/soap/sales-transaction-save-many-partial.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	purchaseTransactionToInput,
	type SalesTransactionInput,
	salesTransactionToInput,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });
	const company = twinfield.company('1000');

	return { sales: company.salesTransactions, purchases: company.purchaseTransactions, requests, twinfield };
}

/** The fixture with `search` replaced, in the escaped XML of the SOAP envelope. */
function replaced(fixture: string, search: string | RegExp, replace: string): string {
	const escapeXml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
	const result = fixture.replace(typeof search === 'string' ? escapeXml(search) : search, escapeXml(replace));

	expect(result).not.toBe(fixture);

	return result;
}

const company = { organisation, code: '1000' };

const SALES_INPUT: SalesTransactionInput = {
	dayBook: 'VRK',
	customer: '1000',
	invoiceNumber: '2026-0044',
	date: '2026-11-09',
	dueDate: '2026-12-09',
	paymentReference: '2026-0044',
	lines: [{ dim1: '8000', value: '100.00', vatCode: 'VH', vatValue: '21.00', description: 'Consultancy' }],
};

describe('salesTransactions', () => {
	it('reads a sales transaction', async () => {
		const { sales } = client(xmlResponse(salesRead));

		const transaction = await sales.get('VRK', 202600012);

		expect(transaction).toMatchObject({
			company,
			dayBook: 'VRK',
			number: 202600012,
			status: 'final',
			invoiceNumber: '2026-0042',
			dueDate: '2026-12-03',
			paymentReference: null,
			freeText1: 'Order 778',
			customer: { code: '1000', type: 'DEB', name: 'Example customer' },
			creditNote: false,
			value: '181.50',
			paid: false,
		});
		expect(transaction.total).toEqual({
			id: 1,
			dim1: { code: '1300', type: 'BAS', name: 'Debiteuren' },
			dim2: { code: '1000', type: 'DEB', name: 'Example customer' },
			debitCredit: 'debit',
			value: '181.50',
			baseValue: '181.50',
			rate: '1',
			repValue: null,
			repRate: null,
			description: 'Total',
			matchStatus: 'available',
			freeChar: null,
			comment: null,
			vatTotal: '31.50',
			vatBaseTotal: '31.50',
			vatRepTotal: null,
			matchLevel: 2,
			relation: 2,
			matchDate: null,
			openValue: null,
			openBaseValue: '181.50',
			openRepValue: null,
			matches: [],
		});
		expect(transaction.details.map((line) => line.value)).toEqual(['100.00', '50.00']);
		expect(transaction.vat.map((line) => line.value)).toEqual(['31.50']);
	});

	it('reads a sales credit note', async () => {
		const { sales } = client(xmlResponse(salesCreditNote));

		const transaction = await sales.get('VRK', 202600013);

		expect(transaction.creditNote).toBe(true);
		expect(transaction.value.startsWith('-')).toBe(true);
	});

	it('refuses a sales transaction without due date, customer or total line', async () => {
		const { sales } = client(
			xmlResponse(replaced(salesRead, '<duedate>20261203</duedate>', '')),
			xmlResponse(replaced(salesRead, /&lt;dim2 name="Example customer".*?&lt;\/dim2&gt;/, '')),
			xmlResponse(replaced(salesRead, '<line type="total" id="1">', '<line type="detail" id="1">')),
			xmlResponse(replaced(salesRead, '<line type="detail" id="2">', '<line type="total" id="2">')),
		);

		await expect(sales.get('VRK', 202600012)).rejects.toThrow('transaction/header/duedate is missing.');
		await expect(sales.get('VRK', 202600012)).rejects.toThrow('dim2 is missing or empty');
		await expect(sales.get('VRK', 202600012)).rejects.toThrow('transaction/lines has no total line.');
		await expect(sales.get('VRK', 202600012)).rejects.toThrow('has more than one total line');
	});

	it('creates a sales invoice with the total line calculated from the lines', async () => {
		const { sales, requests } = client(xmlResponse(salesSave));

		const transaction = await sales.create(SALES_INPUT);

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<transaction destiny="temporary"><header><office>1000</office><code>VRK</code><date>20261109</date>' +
				'<duedate>20261209</duedate><invoicenumber>2026-0044</invoicenumber>' +
				'<paymentreference>2026-0044</paymentreference></header><lines>' +
				'<line type="total" id="1"><dim2>1000</dim2><debitcredit>debit</debitcredit><value>121.00</value></line>' +
				'<line type="detail" id="2"><dim1>8000</dim1><debitcredit>credit</debitcredit><value>100.00</value>' +
				'<description>Consultancy</description><vatcode>VH</vatcode><vatvalue>21.00</vatvalue></line>' +
				'</lines></transaction>',
		);
		expect(transaction).toMatchObject({ number: 202600014, status: 'provisional', value: '121.00' });
		expect(transaction.total.openBaseValue).toBe('121.00');
	});

	it('writes the documented request', async () => {
		const { sales, requests } = client(xmlResponse(salesSave));

		await sales.save({
			dayBook: 'VRK',
			customer: '1000',
			invoiceNumber: '20210-6000',
			date: '2021-05-02',
			currency: 'EUR',
			period: { year: 2021, number: 5 },
			dueDate: '2021-05-06',
			paymentReference: '+++100/0160/01495+++',
			receivablesAccount: '1300',
			raiseWarnings: false,
			lines: [{ dim1: '8020', value: '100.00', vatCode: 'VH', vatValue: '21.00', description: 'Outfit' }],
		});

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<transaction destiny="temporary" raisewarning="false">' +
				'<header><office>1000</office><code>VRK</code><period>2021/05</period><currency>EUR</currency>' +
				'<date>20210502</date><duedate>20210506</duedate><invoicenumber>20210-6000</invoicenumber>' +
				'<paymentreference>+++100/0160/01495+++</paymentreference></header>' +
				'<lines>' +
				'<line type="total" id="1"><dim1>1300</dim1><dim2>1000</dim2><debitcredit>debit</debitcredit>' +
				'<value>121.00</value></line>' +
				'<line type="detail" id="2"><dim1>8020</dim1><debitcredit>credit</debitcredit><value>100.00</value>' +
				'<description>Outfit</description><vatcode>VH</vatcode><vatvalue>21.00</vatvalue></line>' +
				'</lines>' +
				'</transaction>',
		);
	});

	it('books a credit note on the other side', async () => {
		const { sales, requests } = client(xmlResponse(salesSave));

		await sales.save({
			...SALES_INPUT,
			creditNote: true,
			ignoreDuplicateInvoiceWarning: true,
			description: 'Credit note',
			comment: 'Returned',
			freeChar: 'N',
		});

		const request = processXmlRequest(requests[0]?.body);

		expect(request).toContain('<invoicenumber raisewarning="false">2026-0044</invoicenumber>');
		expect(request).toContain(
			'<line type="total" id="1"><dim2>1000</dim2><debitcredit>credit</debitcredit><value>121.00</value>' +
				'<description>Credit note</description><freechar>N</freechar><comment>Returned</comment></line>',
		);
		expect(request).toContain('<line type="detail" id="2"><dim1>8000</dim1><debitcredit>debit</debitcredit>');
	});

	it('checks the invoice values before sending', async () => {
		const { sales, requests } = client();

		await expect(sales.save({ ...SALES_INPUT, invoiceNumber: '' })).rejects.toThrow(
			'A sales transaction needs an invoice number.',
		);
		await expect(sales.save({ ...SALES_INPUT, invoiceNumber: 'x'.repeat(41) })).rejects.toThrow(
			'Invoice number must be at most 40 characters',
		);
		await expect(sales.save({ ...SALES_INPUT, customer: '' })).rejects.toThrow('must not be empty');
		await expect(sales.save({ ...SALES_INPUT, paymentReference: 'x'.repeat(51) })).rejects.toThrow(
			'Payment reference must be at most 50 characters',
		);
		await expect(sales.save({ ...SALES_INPUT, receivablesAccount: 'x'.repeat(17) })).rejects.toThrow(
			'Total line dim1 must be at most 16 characters',
		);
		expect(requests).toHaveLength(0);
	});

	it('updates a sales transaction with all its values', async () => {
		const { sales, requests } = client(xmlResponse(salesCreditNote), xmlResponse(salesSave));
		const current = await client(xmlResponse(salesCreditNote)).sales.get('VRK', 202600013);

		await sales.update('VRK', 202600013, { paymentReference: 'NEW-REF' });

		const request = processXmlRequest(requests[1]?.body);
		const input = salesTransactionToInput(current);

		expect(input).toMatchObject({ creditNote: true, number: 202600013, customer: '1000' });
		expect(request).toContain('<paymentreference>NEW-REF</paymentreference>');
		expect(request).toContain(`<value>${current.value.replace('-', '')}</value>`);
		expect(request).toContain('<line type="total" id="1"><dim1>');
	});

	it('changes the pay status and posts and deletes', async () => {
		const { sales, requests } = client(
			xmlResponse(salesChangePayStatus),
			xmlResponse(salesChangePayStatus),
			xmlResponse(salesPost),
			xmlResponse(salesDelete),
		);

		await sales.excludeFromCollection('VRK', 202600012);
		await sales.includeInCollection('VRK', 202600012);
		await sales.post('VRK', 202600014);
		await sales.delete('VRK', 202600014, 'Booked twice');

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<transaction action="changepaystatus"><office>1000</office><code>VRK</code><number>202600012</number>' +
				'<paystatus>N</paystatus></transaction>',
		);
		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<transaction action="changepaystatus"><office>1000</office><code>VRK</code><number>202600012</number>' +
				'</transaction>',
		);
		expect(processXmlRequest(requests[2]?.body)).toContain('<transaction action="post">');
		expect(processXmlRequest(requests[3]?.body)).toContain('<transaction action="delete" reason="Booked twice">');
	});

	it('saves several sales transactions', async () => {
		const { sales } = client(xmlResponse(salesSaveMany));

		const result = await sales.saveMany([SALES_INPUT, { ...SALES_INPUT, customer: '9999' }]);

		expect(result.saved.map((saved) => saved.transaction.invoiceNumber)).toEqual(['2026-0045']);
		expect(result.failed[0]?.message).toContain('Relatie 9999 bestaat niet.');
		expect(result.failed[0]?.warnings.map((warning) => warning.text)).toEqual([
			'Factuurnummer 2026-0046 is al gebruikt.',
		]);
	});

	it('searches open invoices', async () => {
		const { sales, requests } = client(xmlResponse(finderOpenInvoices));

		const page = await sales.openInvoices().customer('1000').pattern('2026-*').limit(10).offset(0).get();

		expect(requests[0]?.body).toContain('<type>IVT</type>');
		expect(requests[0]?.body).toContain('<pattern>2026-*</pattern>');
		expect(requests[0]?.body).toMatch(/<string>dim2<\/string>\s*<string>1000<\/string>/);
		expect(page).toEqual({
			totalRows: 3,
			items: [
				{
					company,
					invoiceNumber: '2026-0042',
					amount: '181.50',
					relation: '1000',
					relationName: 'Example customer',
					debitCredit: 'credit',
				},
				{
					company,
					invoiceNumber: '2026-0043',
					amount: '121.00',
					relation: '1000',
					relationName: 'Example customer',
					debitCredit: 'debit',
				},
				{
					company,
					invoiceNumber: 'INV-778',
					amount: '50.00',
					relation: '2000',
					relationName: 'Example supplier',
					debitCredit: 'debit',
				},
			],
		});
	});

	it('searches open invoices with the other options', async () => {
		const { purchases, requests } = client(
			xmlResponse(finderOpenInvoices),
			xmlResponse(finderOpenInvoices),
			xmlResponse(finderOpenInvoices),
		);
		const search = purchases.openInvoices().supplier('2000').dim1('1600').value('50').openValue('50.00');

		expect(await search.count()).toBe(3);
		expect(await search.toArray()).toHaveLength(3);

		const invoices: string[] = [];

		for await (const invoice of search) {
			invoices.push(invoice.invoiceNumber);
		}

		expect(invoices).toEqual(['2026-0042', '2026-0043', 'INV-778']);
		expect(requests[0]?.body).toMatch(/<string>value<\/string>\s*<string>50.00<\/string>/);
		expect(requests[0]?.body).toMatch(/<string>openvalue<\/string>\s*<string>50.00<\/string>/);
		expect(requests[0]?.body).toMatch(/<string>dim1<\/string>\s*<string>1600<\/string>/);
	});

	it('refuses a malformed open invoice row', async () => {
		const rows = [
			['<string>D</string>', '<string>X</string>', 'debit/credit is not D or C'],
			['<string>181.50</string>', '<string>-181.50</string>', 'the amount is not a positive amount'],
			['<string>2026-0042</string>', '<string></string>', 'no invoice number or relation'],
			['<string>Example customer</string>', '', 'expected 5 columns'],
		] as const;

		for (const [search, replace, message] of rows) {
			const { sales } = client(xmlResponse(finderOpenInvoices.replace(search, replace)));

			await expect(sales.openInvoices().get()).rejects.toThrow(message);
		}
	});

	it('belongs to a company', async () => {
		const { twinfield } = client();

		await expect(twinfield.salesTransactions.get('VRK', 1)).rejects.toBeInstanceOf(CompanyError);
		await expect(twinfield.salesTransactions.openInvoices().get()).rejects.toBeInstanceOf(CompanyError);
	});
});

describe('purchaseTransactions', () => {
	it('reads a purchase transaction', async () => {
		const { purchases } = client(xmlResponse(purchaseRead));

		const transaction = await purchases.get('INK', 202600012);

		expect(transaction).toMatchObject({
			dayBook: 'INK',
			invoiceNumber: 'F-2026-0042',
			dueDate: '2026-12-03',
			supplier: { code: '2000', type: 'CRD', name: 'Example supplier' },
			creditNote: false,
			value: '181.50',
			paid: false,
		});
		expect(transaction.total.openBaseValue).toBe('-181.50');
	});

	it('reads a purchase credit note in another currency, with matches', async () => {
		const { purchases } = client(xmlResponse(purchaseCreditNote));

		const transaction = await purchases.get('INK', 202600013);

		expect(transaction).toMatchObject({
			currency: 'USD',
			originReference: 'f386393c-e4ba-439a-add4-3b366535d7bf',
			paymentReference: '+++100/0160/01495+++',
			creditNote: true,
			value: '-121.00',
			paid: true,
		});
		expect(transaction.total).toMatchObject({
			rate: '0.921700000',
			repValue: '121.00',
			repRate: '1.000000000',
			vatRepTotal: '21.00',
			matchStatus: 'matched',
			matchDate: '2026-11-06',
			freeChar: 'N',
			comment: 'Returned goods',
			matches: [
				{
					status: 'final',
					matchDate: '2026-11-06',
					matchValue: '121.00',
					lines: [{ dayBook: 'BNK', number: 202600050, line: 2, matchValue: '121.00' }],
				},
			],
		});
	});

	it('reads a purchase transaction without due date', async () => {
		const { purchases } = client(xmlResponse(replaced(purchaseRead, '<duedate>20261203</duedate>', '')));

		expect((await purchases.get('INK', 202600012)).dueDate).toBeNull();
	});

	it('refuses a match line with another method', async () => {
		const { purchases } = client(
			xmlResponse(replaced(purchaseCreditNote, '<method>payment</method>', '<method>writeoff</method>')),
		);

		await expect(purchases.get('INK', 202600013)).rejects.toThrow('/method is "writeoff", expected payment.');
	});

	it('creates a purchase invoice with the total line on the credit side', async () => {
		const { purchases, requests } = client(xmlResponse(purchaseSave));

		const transaction = await purchases.create({
			dayBook: 'INK',
			supplier: '2000',
			invoiceNumber: 'F-2026-0044',
			date: '2026-11-09',
			payablesAccount: '1600',
			lines: [{ dim1: '7000', value: '100.00', vatCode: 'IH', vatValue: '21.00' }],
		});

		expect(processXmlRequest(requests[0]?.body)).toContain(
			'<line type="total" id="1"><dim1>1600</dim1><dim2>2000</dim2><debitcredit>credit</debitcredit>' +
				'<value>121.00</value></line><line type="detail" id="2"><dim1>7000</dim1>' +
				'<debitcredit>debit</debitcredit>',
		);
		expect(transaction).toMatchObject({ number: 202600014, value: '121.00' });
	});

	it('books a purchase credit note on the other side', async () => {
		const { purchases, requests } = client(xmlResponse(purchaseSave));

		await purchases.save({
			dayBook: 'INK',
			supplier: '2000',
			invoiceNumber: 'CN-1',
			date: '2026-11-09',
			creditNote: true,
			lines: [{ dim1: '7000', value: '100.00', vatCode: 'IH', vatValue: '21.00' }],
		});

		expect(processXmlRequest(requests[0]?.body)).toContain(
			'<line type="total" id="1"><dim2>2000</dim2><debitcredit>debit</debitcredit><value>121.00</value></line>' +
				'<line type="detail" id="2"><dim1>7000</dim1><debitcredit>credit</debitcredit>',
		);
	});

	it('keeps all values of a purchase transaction in its input', async () => {
		const { purchases } = client(xmlResponse(purchaseCreditNote));

		const input = purchaseTransactionToInput(await purchases.get('INK', 202600013));

		expect(input).toMatchObject({
			dayBook: 'INK',
			number: 202600013,
			supplier: '2000',
			payablesAccount: '1600',
			invoiceNumber: 'F-2026-0043',
			creditNote: true,
			currency: 'USD',
			dueDate: '2026-12-05',
			paymentReference: '+++100/0160/01495+++',
			description: 'Credit note F-2026-0043',
			comment: 'Returned goods',
			freeChar: 'N',
		});
		expect(input.lines[0]).toMatchObject({ debitCredit: 'credit', dim1: '7000', value: '100.00', rate: '0.921700000' });
	});

	it('changes the pay status, posts, deletes and saves several', async () => {
		const { purchases, requests } = client(
			xmlResponse(purchaseChangePayStatus),
			xmlResponse(purchaseChangePayStatus),
			xmlResponse(purchasePost),
			xmlResponse(purchaseDelete),
			xmlResponse(purchaseSaveMany),
		);
		const input = {
			dayBook: 'INK',
			supplier: '2000',
			invoiceNumber: 'F-1',
			date: '2026-11-09',
			lines: [{ dim1: '7000', value: '50.00' }],
		};

		await purchases.excludeFromPaymentRuns('INK', 202600012);
		await purchases.includeInPaymentRuns('INK', 202600012);
		await purchases.post('INK', 202600014);
		await purchases.delete('INK', 202600014, 'Booked twice');
		const result = await purchases.saveMany([input, input]);

		expect(processXmlRequest(requests[0]?.body)).toContain('<paystatus>N</paystatus>');
		expect(processXmlRequest(requests[1]?.body)).not.toContain('<paystatus>');
		expect(result.saved).toHaveLength(1);
		expect(result.failed).toHaveLength(1);
	});

	it('refuses an invalid response value', async () => {
		const { purchases } = client(
			xmlResponse(replaced(purchaseRead, '<value>181.50</value>', '<value>181.505</value>')),
		);

		await expect(purchases.get('INK', 202600012)).rejects.toBeInstanceOf(UnexpectedResponseError);
	});
});
