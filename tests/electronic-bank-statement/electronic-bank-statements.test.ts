import created from '@solvebeam/twinfield-fixtures/soap/electronic-bank-statement-create.xml?raw';
import failed from '@solvebeam/twinfield-fixtures/soap/electronic-bank-statement-create-failed.xml?raw';
import createdMany from '@solvebeam/twinfield-fixtures/soap/electronic-bank-statement-create-many.xml?raw';
import list from '@solvebeam/twinfield-fixtures/soap/electronic-bank-statements-list.xml?raw';
import listEmpty from '@solvebeam/twinfield-fixtures/soap/electronic-bank-statements-list-empty.xml?raw';
import listInvalidAmount from '@solvebeam/twinfield-fixtures/soap/electronic-bank-statements-list-invalid-amount.xml?raw';
import listUnposted from '@solvebeam/twinfield-fixtures/soap/electronic-bank-statements-list-unposted.xml?raw';
import { describe, expect, it } from 'vitest';
import { CompanyError, type ElectronicBankStatementInput, ProcessXmlError, Twinfield } from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens: staticTokens(), fetch }), requests };
}

function statements(...responses: Response[]) {
	const { twinfield, requests } = client(...responses);

	return { statements: twinfield.company('1000').electronicBankStatements, requests };
}

/** The `<Query>` element of the request. */
function message(body: string | undefined): string {
	return /<s:Body>(.*)<\/s:Body>/.exec(body ?? '')?.[1] ?? '';
}

/** The ProcessXml request, unescaped. */
function xmlRequest(body: string | undefined): string {
	return (/<xmlRequest>(.*)<\/xmlRequest>/.exec(body ?? '')?.[1] ?? '')
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&quot;', '"')
		.replaceAll('&amp;', '&');
}

const company = { organisation, code: '1000' };

const input: ElectronicBankStatementInput = {
	iban: 'NL91ABNA0417164300',
	date: '2026-11-09',
	number: 2,
	startValue: '7.68',
	closeValue: '151.18',
	lines: [
		{
			debitCredit: 'credit',
			value: '151',
			description: 'Invoice 2026-0042',
			type: 'N100',
			contraIban: 'NL20INGB0001234567',
		},
		{ debitCredit: 'debit', value: '7.50', description: 'Bank costs', type: 'N999' },
	],
};

describe('electronicBankStatements.list', () => {
	it('lists statements with lines and allocations', async () => {
		const { statements: resource, requests } = statements(xmlResponse(list));

		const [statement] = await resource.list('2025-10-01', '2025-10-31');

		expect(requests[0]?.url).toContain('/webservices/BankStatementService.svc');
		expect(message(requests[0]?.body)).toContain(
			'i:type="a:GetBankStatements"><a:IncludePostedStatements>true</a:IncludePostedStatements>' +
				'<a:StatementDateFrom>2025-10-01T00:00:00</a:StatementDateFrom>' +
				'<a:StatementDateTo>2025-10-31T00:00:00</a:StatementDateTo></Query>',
		);
		expect(statement).toMatchObject({
			company,
			bankBook: 'GWPO',
			number: 4914,
			subId: 1,
			accountNumber: '127160099',
			iban: 'TS04ODEF6943262301',
			date: '2025-10-04',
			currency: 'EUR',
			openingBalance: '32179.30',
			closingBalance: '12278.60',
			transactionNumber: 838025747,
		});
		expect(statement?.lines.map((line) => line.lineId)).toEqual(Array.from({ length: 14 }, (_, index) => index + 1));

		const paid = statement?.lines[0];

		expect(paid).toMatchObject({
			amount: '-25.18',
			baseAmount: '-25.18',
			contraAccountNumber: null,
			contraIban: 'CE15WDEA0005422626',
			contraAccountName: 'Ioykcnakp Shujp Z.D.',
			paymentReference: null,
			description: 'QNB 19732535',
			transactionTypeId: 'S279',
			reference: '5312341SU613356',
			endToEndId: '5312341SU613356',
			returnReason: null,
			recognition: 'ContraIban',
			allocationMethods: [],
			allocationRuleStorageLevel: 'NotStored',
		});
		expect(paid?.allocations).toEqual([
			{
				type: 'Supplier',
				amount: '713.84',
				baseAmount: '713.84',
				debitCredit: 'debit',
				dimensions: { 1: '63821', 2: '7039' },
				descriptionFormat: null,
				saveDescriptionFormatToAllocationRule: false,
				chequeNumber: null,
				payingInSlipNumber: null,
				vatLines: [],
				matchings: [{ dayBook: 'RLU', number: 823698474, lineId: 1, baseValue: '-25.18' }],
			},
		]);
		expect(statement?.lines[1]?.allocationMethods).toEqual([
			{ type: 'ContraIban', text: 'HS41BRSA7621850265', amountOperator: null, amount: null },
			{ type: 'Description', text: 'Cnhsh Ory', amountOperator: null, amount: null },
		]);
	});

	it('reads an unposted statement with VAT and an amount rule', async () => {
		const [statement] = await statements(xmlResponse(listUnposted)).statements.list('2026-11-09', '2026-11-09', {
			includePosted: false,
		});
		const line = statement?.lines[0];

		expect(statement).toMatchObject({ accountNumber: null, subId: 2, transactionNumber: null });
		expect(line).toMatchObject({
			recognition: null,
			paymentReference: 'RF18539007547034',
			returnReason: 'AC04',
			allocationMethods: [{ type: 'Amount', text: null, amountOperator: 'MoreThan', amount: '100.00' }],
		});
		expect(line?.allocations[0]).toMatchObject({
			chequeNumber: 'CHQ-0042',
			payingInSlipNumber: 12345,
			saveDescriptionFormatToAllocationRule: true,
			vatLines: [{ code: 'VH', turnover: '100.00', value: '21.00', valueOverridden: false }],
		});
	});

	it('lists by creation date', async () => {
		const { statements: resource, requests } = statements(xmlResponse(listEmpty), xmlResponse(listEmpty));

		expect(await resource.listByCreationDate({ from: '2026-11-08T06:00:00' })).toEqual([]);
		await resource.listByCreationDate({ from: '2026-11-01', to: '2026-11-08' }, { includePosted: false });

		expect(message(requests[0]?.body)).toContain(
			'i:type="a:GetBankStatementsByCreationDate"><a:CreationDateFrom>2026-11-08T06:00:00</a:CreationDateFrom>' +
				'<a:IncludePostedStatements>true</a:IncludePostedStatements></Query>',
		);
		expect(message(requests[1]?.body)).toContain(
			'<a:CreationDateFrom>2026-11-01T00:00:00</a:CreationDateFrom>' +
				'<a:CreationDateTo>2026-11-08T00:00:00</a:CreationDateTo>' +
				'<a:IncludePostedStatements>false</a:IncludePostedStatements>',
		);
	});

	it('checks the period and the company before sending', async () => {
		const { twinfield, requests } = client();
		const resource = twinfield.company('1000').electronicBankStatements;

		await expect(resource.list('2026-11-31', '2026-12-01')).rejects.toThrow('"2026-11-31" is not a date');
		await expect(resource.list('2026-11-02', '2026-11-01')).rejects.toThrow(
			'From date 2026-11-02 is after to date 2026-11-01.',
		);
		await expect(resource.listByCreationDate({})).rejects.toThrow('Give a from date, a to date or both.');
		await expect(resource.listByCreationDate({ to: '2026-11-01 10:00' })).rejects.toThrow(
			'To date must be yyyy-mm-dd or yyyy-mm-ddThh:mm:ss',
		);
		await expect(
			resource.listByCreationDate({ from: '2026-11-01T10:00:00', to: '2026-11-01T09:00:00' }),
		).rejects.toThrow(TypeError);
		await expect(twinfield.electronicBankStatements.list('2026-11-01', '2026-11-30')).rejects.toThrow(CompanyError);
		expect(requests).toHaveLength(0);
	});

	it('refuses an amount with more than two decimals', async () => {
		await expect(
			statements(xmlResponse(listInvalidAmount)).statements.list('2026-11-09', '2026-11-09'),
		).rejects.toThrow('is not an amount with at most 2 decimals');
	});
});

describe('electronicBankStatements.create', () => {
	it('imports a statement and reads the allocation', async () => {
		const { statements: resource, requests } = statements(xmlResponse(created));

		const statement = await resource.create(input);

		expect(xmlRequest(requests[0]?.body)).toBe(
			'<statements importduplicate="0"><statement target="electronicstatements">' +
				'<iban>NL91ABNA0417164300</iban><date>20261109</date><statementnumber>2</statementnumber>' +
				'<office>1000</office><startvalue>7.68</startvalue><closevalue>151.18</closevalue><transactions>' +
				'<transaction><contraiban>NL20INGB0001234567</contraiban><type>N100</type><debitcredit>credit</debitcredit>' +
				'<value>151.00</value><description>Invoice 2026-0042</description></transaction>' +
				'<transaction><type>N999</type><debitcredit>debit</debitcredit><value>7.50</value>' +
				'<description>Bank costs</description></transaction></transactions></statement></statements>',
		);
		expect(statement).toEqual({
			company,
			bankBook: 'BNK',
			bankBookName: 'Bank',
			account: null,
			iban: 'NL91ABNA0417164300',
			date: '2026-11-09',
			currency: 'EUR',
			number: 2,
			startValue: '7.68',
			closeValue: '151.18',
			lines: [
				{
					debitCredit: 'credit',
					value: '151.00',
					description: 'Invoice 2026-0042',
					type: 'N100',
					reference: null,
					contraIban: null,
					contraAccount: null,
					endToEndId: null,
					returnReason: null,
					dimensions: {
						1: { code: '1300', type: 'BAS', name: 'Debtors control' },
						2: { code: '1000', type: 'DEB', name: 'Example customer' },
					},
				},
				{
					debitCredit: 'debit',
					value: '7.50',
					description: 'Bank costs',
					type: 'N999',
					reference: null,
					contraIban: null,
					contraAccount: null,
					endToEndId: null,
					returnReason: null,
					dimensions: { 1: { code: '2300', type: 'BAS', name: 'Suspense account' } },
				},
			],
		});
	});

	it('writes the bank book, currency, contra account and duplicate flag', async () => {
		const { statements: resource, requests } = statements(xmlResponse(created));

		await resource.create(
			{
				bankBook: 'BNK',
				currency: 'EUR',
				sortCode: '123',
				lines: [
					{
						debitCredit: 'credit',
						value: '1.5',
						contraAccount: '123456789',
						contraName: 'A & B',
						reference: 'R',
						endToEndId: 'E2E',
						returnReason: 'AC04',
					},
				],
			},
			{ importDuplicate: true },
		);

		expect(xmlRequest(requests[0]?.body)).toBe(
			'<statements importduplicate="1"><statement target="electronicstatements"><currency>EUR</currency>' +
				'<code>BNK</code><office>1000</office><sortcode>123</sortcode><transactions><transaction>' +
				'<contraaccount name="A &amp; B">123456789</contraaccount><reference>R</reference>' +
				'<debitcredit>credit</debitcredit><value>1.50</value><endtoendid>E2E</endtoendid>' +
				'<returnreason>AC04</returnreason></transaction></transactions></statement></statements>',
		);
	});

	it('accepts negative balances that add up', async () => {
		const { statements: resource, requests } = statements(xmlResponse(created));

		await resource.create({ ...input, startValue: '-200', closeValue: '-56.5' });

		expect(xmlRequest(requests[0]?.body)).toContain('<startvalue>-200.00</startvalue><closevalue>-56.50</closevalue>');
	});

	it('throws ProcessXmlError when Twinfield refuses the statement', async () => {
		const error = await statements(xmlResponse(failed))
			.statements.create({ iban: 'NL02ABNA0123456789', lines: [{ debitCredit: 'credit', value: '10' }] })
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as ProcessXmlError).result.errors()[0]?.text).toBe('Er is geen bankboek met dit rekeningnummer.');
	});

	it('checks the input before sending', async () => {
		const { statements: resource, requests } = statements();
		const line = { debitCredit: 'credit', value: '10' } as const;

		await expect(resource.create({ lines: [line] })).rejects.toThrow('Give exactly one of iban, account and bankBook');
		await expect(resource.create({ iban: 'X', bankBook: 'BNK', lines: [line] })).rejects.toThrow('exactly one');
		await expect(resource.create({ iban: ' ', lines: [line] })).rejects.toThrow('IBAN must not be empty');
		await expect(resource.create({ iban: 'X', lines: [] })).rejects.toThrow('at least one line');
		await expect(resource.create({ iban: 'X', number: 0, lines: [line] })).rejects.toThrow(
			'number must be a whole number of 1 or more',
		);
		await expect(resource.create({ iban: 'X', date: '9-11-2026', lines: [line] })).rejects.toThrow(
			'Bank statement date must be a date yyyy-mm-dd',
		);
		await expect(resource.create({ bankBook: 'bnk', lines: [line] })).rejects.toThrow('is not a code');
		await expect(resource.create({ iban: 'X', lines: [{ ...line, value: '0' }] })).rejects.toThrow(
			'must be more than zero, got 0.00',
		);
		await expect(resource.create({ iban: 'X', lines: [{ ...line, value: '-1' }] })).rejects.toThrow(
			'must be more than zero',
		);
		await expect(resource.create({ iban: 'X', lines: [{ ...line, type: 'N1000' }] })).rejects.toThrow(
			'type must be at most 4 characters',
		);
		await expect(
			resource.create({ iban: 'X', lines: [{ ...line, contraIban: 'NL', contraAccount: '1' }] }),
		).rejects.toThrow('not both');
		await expect(resource.create({ iban: 'X', lines: [{ ...line, contraName: 'A' }] })).rejects.toThrow(
			'A contra name needs a contra account number',
		);
		await expect(resource.create({ ...input, closeValue: '151.19' })).rejects.toThrow(
			'The lines do not add up: opening balance 7.68 plus 143.50 is 151.18, but the closing balance is 151.19.',
		);
		expect(requests).toHaveLength(0);
	});
});

describe('electronicBankStatements.createMany', () => {
	it('gives the result per statement, with its own messages', async () => {
		const { statements: resource, requests } = statements(xmlResponse(createdMany));
		const refused: ElectronicBankStatementInput = {
			iban: 'NL02ABNA0123456789',
			date: '2026-11-09',
			lines: [{ debitCredit: 'credit', value: '10.00', description: 'Payment' }],
		};

		const results = await resource.createMany([input, refused]);

		expect(xmlRequest(requests[0]?.body)).toMatch(
			/^<statements importduplicate="0">(<statement .*?<\/statement>){2}<\/statements>$/,
		);
		expect(results).toHaveLength(2);
		expect(results[0]).toMatchObject({ status: 'created', index: 0, input, warnings: [] });
		expect(results[0]?.status === 'created' && results[0].statement.number).toBe(2);
		expect(results[1]).toMatchObject({
			status: 'failed',
			index: 1,
			input: refused,
			errors: [
				{ type: 'error', text: 'Er is geen bankboek met dit rekeningnummer.', path: 'statements/statement[2]/iban' },
			],
			warnings: [],
		});
		expect(await resource.createMany([])).toEqual([]);
	});

	it('refuses a response with another number of statements', async () => {
		await expect(statements(xmlResponse(created)).statements.createMany([input, input])).rejects.toThrow(
			'Sent 2 bank statements, got 1 back.',
		);
	});
});
