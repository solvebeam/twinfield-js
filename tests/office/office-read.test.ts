import faultNoCompany from '@solvebeam/twinfield-fixtures/soap/office-fault-no-company.xml?raw';
import officeRead from '@solvebeam/twinfield-fixtures/soap/office-read.xml?raw';
import readError from '@solvebeam/twinfield-fixtures/soap/office-read-error.xml?raw';
import invalidBoolean from '@solvebeam/twinfield-fixtures/soap/office-read-invalid-boolean.xml?raw';
import minimal from '@solvebeam/twinfield-fixtures/soap/office-read-minimal.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/office-read-not-found.xml?raw';
import unknownType from '@solvebeam/twinfield-fixtures/soap/office-read-unknown-type.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	ClassicServiceFaultError,
	CompanyError,
	OfficeField,
	OfficeNotFoundError,
	ProcessXmlError,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens: staticTokens(), fetch }), requests };
}

function companyHeader(body: string | undefined): string | undefined {
	return /<CompanyCode>(.*?)<\/CompanyCode>/.exec(body ?? '')?.[1];
}

describe('offices.get', () => {
	it('reads an office with all its settings', async () => {
		const { twinfield, requests } = client(xmlResponse(officeRead));

		const office = await twinfield.company('1001').offices.get('1000');

		expect(requests[0]?.body).toContain(
			'<xmlRequest>&lt;read&gt;&lt;type&gt;office&lt;/type&gt;&lt;code&gt;1000&lt;/code&gt;&lt;/read&gt;</xmlRequest>',
		);
		expect(companyHeader(requests[0]?.body)).toBe('1001');

		expect(office).toEqual({
			organisation,
			code: '1000',
			name: 'Example Holding B.V.',
			shortName: 'Holding',
			status: 'active',
			created: '2014-09-15T21:20:45',
			modified: '2026-02-03T14:38:46',
			touched: 29,
			user: { code: 'JANE', name: 'Jane Example', shortName: 'Jane' },
			general: {
				baseCurrency: { code: 'EUR', name: 'Euro', shortName: 'Euro' },
				reportingCurrency: { code: 'EUR', name: 'Euro', shortName: 'Euro' },
				type: 'accountantinternal',
				demo: false,
				vatNumber: 'NL001234567B01',
				soleTraderVatNumber: 'NL001234568B02',
				cocNumber: '12345678',
				currentYear: null,
				currentPeriod: null,
				numberOfPeriods: null,
				lastClosedYear: 2025,
				creditorIdentifier: 'NL00ZZZ123456780000',
				defaultBank: { code: 'BNK', name: 'Bank', shortName: 'Bank' },
				defaultMatching: { code: '070', name: 'Match suspense accounts', shortName: '070' },
				region: 'NORTH',
				hierarchy: 'STANDARD',
				template: false,
				templateOffice: null,
				editDimensionName: true,
				allowMultipleControlAccounts: false,
				paymentDiscount: 'vatexclusive',
				scheme: 'invoice',
				allowIcMt940: true,
				lockWordInvoice: false,
				sicMajorGroup: null,
				address: {
					field1: 'Main street 1',
					field2: 'Building A',
					field3: null,
					field4: null,
					field5: null,
					field6: null,
					postcode: '1234 AB',
					city: 'Utrecht',
					country: { code: 'NL', name: 'Nederland', shortName: null },
					telephone: '030-1234567',
					fax: null,
				},
			},
			systemDimensions: {
				accountsReceivable: { code: '1300', name: 'Trade debtors', readOnly: true },
				accountsPayable: { code: '1600', name: 'Trade creditors', readOnly: true },
				suspenseAccount: { code: '1700', name: 'Suspense account', readOnly: true },
				workInProgress: null,
				profitRiseProjects: null,
				turnover: { code: '8000', name: 'Turnover', readOnly: false },
				exchangeDifference: {
					debit: { code: '4608', name: 'Exchange differences', readOnly: false },
					credit: { code: '4608', name: 'Exchange differences', readOnly: false },
				},
				paymentDifference: {
					debit: { code: '4607', name: 'Payment differences', readOnly: true },
					credit: { code: '4607', name: 'Payment differences', readOnly: true },
				},
				discount: { debit: null, credit: null },
				teqCostCenter: null,
				assetCostCenter: { code: '00000', name: 'General', readOnly: true },
				openingBalance: { code: '0850', name: 'Result for the year', readOnly: true },
				closeProfitAndLoss: { code: '9999', name: 'Contra result', readOnly: true },
				forBalYnd: null,
			},
			systemDimensionTypes: {
				accountsReceivable: { code: 'DEB', name: 'Customers', shortName: 'Customers' },
				accountsPayable: { code: 'CRD', name: 'Suppliers', shortName: 'Suppliers' },
				balance: { code: 'BAS', name: 'Balance sheet', shortName: 'Balance' },
				profitAndLoss: { code: 'PNL', name: 'Profit & loss', shortName: 'Profit & loss' },
				fixedAssets: { code: 'AST', name: 'Fixed assets', shortName: 'Fixed assets' },
				projects: { code: 'PRJ', name: 'Projects', shortName: 'Projects' },
				costCenters: { code: 'KPL', name: 'Cost centers', shortName: 'Cost centers' },
				activities: { code: 'ACT', name: 'Activities', shortName: 'Activities' },
			},
			creditManagement: {
				daysAfterDueDate: 14,
				daysAfterDueDateAmount: '500.00',
				daysAfterPartPayment: 7,
				invoiceBrowse: { code: '160', name: 'Credit management call list', shortName: 'Call list' },
				invoiceExplodeBrowse: { code: '161', name: 'Credit management', shortName: 'Reminders' },
				prompts: { 1: 'fin.trs.line.dim2', 2: 'fin.trs.line.invnumber' },
				sort: [
					{ field: 'fin.trs.line.datedue', order: 'ascending' },
					{ field: 'fin.trs.line.dim2', order: 'ascending' },
					{ field: 'fin.trs.line.invnumber', order: 'descending' },
				],
			},
			vatManagement: {
				taxpayer: {
					id: '001234567B01',
					soleTraderId: '001234568B02',
					name: 'J. Example',
					telephone: '030-1234567',
				},
				intermediary: {
					id: '123456',
					soleTraderId: null,
					name: 'Example Accountants B.V.',
					telephone: '030-7654321',
				},
				seb: { id: null, soleTraderId: null, name: null, telephone: null },
				taxGroup: { code: '013', name: 'Fiscal unity Example', shortName: null },
				declarationTimeframe: 1,
				startingQuarter: 21,
				icpTimeframe: 1,
				mayEstimate: false,
				includeProvisionalPurchaseOrSalesTransactions: true,
				includeProvisionalCashOrBankTransactions: false,
				includeProvisionalJournalTransactions: false,
				vatRollover: false,
				fiscalYearTimeframeStart: 1,
				defaultGatewayType: 'DIGIPOORT',
				defaultGatewayCode: 'PKI_EXAMPLE',
				accountingScheme: 'invoicebased',
			},
			fixedAssets: {
				transaction: { code: 'ACTIVA', name: 'Depreciation', shortName: 'Depreciation' },
				browsePurchase: { code: '310', name: 'Asset transaction lines', shortName: 'Asset lines' },
				browseDepreciate: { code: '310', name: 'Asset transaction lines', shortName: 'Asset lines' },
				browseReconcile: '310',
			},
			intercompany: {
				status: 'both',
				outgoing: [
					{
						office: { code: '1001', name: 'Example Retail B.V.', shortName: 'Retail' },
						transaction: null,
						dimension1: { code: '1320', type: 'BAS', name: 'Receivable from group companies' },
						dimension2: null,
						dimension3: null,
						description: 'Current account',
						indirect: false,
						indirectOffice: null,
					},
				],
				incoming: [
					{
						office: { code: '1002', name: null, shortName: null },
						transaction: { code: 'RC', name: 'Current account', shortName: 'RC' },
						dimension1: { code: '1640', type: 'BAS', name: 'Payable to group companies' },
						dimension2: null,
						dimension3: null,
						description: null,
						indirect: false,
						indirectOffice: null,
					},
				],
			},
			regional: { dateFormat: 'dd/mm/yyyy', thousandsSeparator: '.', decimalSeparator: ',' },
			lockedFields: [OfficeField.DeclarationTimeframe, OfficeField.StartingQuarter],
		});
		// Plain data: it survives JSON.
		expect(JSON.parse(JSON.stringify(office))).toEqual(office);
	});

	it('reads a minimal office', async () => {
		const office = await client(xmlResponse(minimal)).twinfield.offices.get('1001');

		expect(office.code).toBe('1001');
	});

	it('uses the office itself as company on a client without company', async () => {
		const { twinfield, requests } = client(xmlResponse(officeRead));

		await twinfield.offices.get('1000');

		expect(companyHeader(requests[0]?.body)).toBe('1000');
	});

	it('reads the office of the client', async () => {
		const { twinfield, requests } = client(xmlResponse(officeRead));

		expect((await twinfield.company('1000').offices.current()).code).toBe('1000');
		expect(requests[0]?.body).toContain('&lt;code&gt;1000&lt;/code&gt;');
		await expect(twinfield.offices.current()).rejects.toThrow(CompanyError);
	});

	it('throws OfficeNotFoundError when the office does not exist', async () => {
		const error = await client(xmlResponse(notFound))
			.twinfield.company('1000')
			.offices.get('9999')
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(OfficeNotFoundError);
		expect(error).toMatchObject({
			officeCode: '9999',
			reason: 'Administratie (9999) bestaat niet.',
			message: 'Office 9999 not found: Administratie (9999) bestaat niet.',
		});
		expect((error as Error).cause).toBeInstanceOf(ProcessXmlError);
	});

	it('throws OfficeNotFoundError when Twinfield refuses the unknown office as company', async () => {
		const error = await client(xmlResponse(faultNoCompany, { status: 500 }))
			.twinfield.offices.get('9999')
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(OfficeNotFoundError);
		expect((error as OfficeNotFoundError).officeCode).toBe('9999');
		expect((error as Error).cause).toBeInstanceOf(ClassicServiceFaultError);
	});

	it('keeps the fault when the client has a company', async () => {
		await expect(
			client(xmlResponse(faultNoCompany, { status: 500 }))
				.twinfield.company('1000')
				.offices.get('9999'),
		).rejects.toThrow(ClassicServiceFaultError);
	});

	it('keeps other errors', async () => {
		await expect(client(xmlResponse(readError)).twinfield.company('1000').offices.get('1000')).rejects.toThrow(
			ProcessXmlError,
		);
	});

	it('finds an office, or undefined when it does not exist', async () => {
		const { twinfield } = client(xmlResponse(officeRead), xmlResponse(notFound));
		const offices = twinfield.company('1000').offices;

		expect((await offices.find('1000'))?.name).toBe('Example Holding B.V.');
		expect(await offices.find('9999')).toBeUndefined();
	});

	it('refuses values it does not know', async () => {
		await expect(client(xmlResponse(invalidBoolean)).twinfield.offices.get('1000')).rejects.toThrow(
			'office/vatmanagement/includepurchaseorsalesprovisionaltransactions is "true", expected True or False.',
		);
		await expect(client(xmlResponse(unknownType)).twinfield.offices.get('1000')).rejects.toThrow(
			new UnexpectedResponseError(
				'office/general/type is "sme", expected one of accountantinternal, accountantexternal.',
			),
		);
	});
});
