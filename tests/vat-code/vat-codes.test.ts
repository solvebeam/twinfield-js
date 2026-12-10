import detailsGet from '@solvebeam/twinfield-fixtures/rest/vat-codes-get.json?raw';
import detailsList from '@solvebeam/twinfield-fixtures/rest/vat-codes-list.json?raw';
import finderVatCodes from '@solvebeam/twinfield-fixtures/soap/finder-vat-codes.xml?raw';
import activate from '@solvebeam/twinfield-fixtures/soap/vat-activate.xml?raw';
import deleted from '@solvebeam/twinfield-fixtures/soap/vat-delete.xml?raw';
import deleteHidden from '@solvebeam/twinfield-fixtures/soap/vat-delete-hidden.xml?raw';
import read from '@solvebeam/twinfield-fixtures/soap/vat-read.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/vat-read-not-found.xml?raw';
import readReverseCharge from '@solvebeam/twinfield-fixtures/soap/vat-read-reverse-charge.xml?raw';
import readWithoutGroup from '@solvebeam/twinfield-fixtures/soap/vat-read-without-group.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/vat-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/vat-save-error.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	applyPercentage,
	CompanyError,
	latestVatPercentage,
	ProcessXmlError,
	Twinfield,
	toPercentage,
	UnexpectedResponseError,
	type VatCode,
	VatCodeAlreadyExistsError,
	type VatCodeInput,
	VatCodeNotFoundError,
	vatCodeInput,
	vatOn,
	vatPercentageOn,
	vatRateOn,
	withNewVatPercentage,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

const COMPANY_ID = 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9';
const BASE = `https://example.twinfield.com/Api/organisations/${organisation.id}/companies/${COMPANY_ID}/vat/vatcodes`;

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { vatCodes: twinfield.company('1000', COMPANY_ID).vatCodes, requests };
}

function json(text: string): Response {
	return new Response(text, { status: 200, headers: { 'Content-Type': 'application/json' } });
}

/** The fixture with `search` replaced, in the escaped XML of the SOAP envelope; a RegExp replaces all matches. */
function replaced(fixture: string, search: string | RegExp, replace: string): string {
	const escapeXml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
	const result =
		typeof search === 'string'
			? fixture.replace(escapeXml(search), escapeXml(replace))
			: fixture.replace(search, escapeXml(replace));

	expect(result).not.toBe(fixture);

	return result;
}

async function vatCode(fixture: string): Promise<VatCode> {
	return client(xmlResponse(fixture)).vatCodes.get('VH');
}

const company = { organisation, code: '1000' };

const READ_REQUEST = '<read><office>1000</office><type>vat</type><code>VH</code></read>';

const SAVE_REQUEST =
	'<vat><office>1000</office><code>VH</code><name>BTW 21%</name><shortname>VH 21%</shortname>' +
	'<type>sales</type><percentages><percentage><date>20260101</date><percentage>21</percentage>' +
	'<name>BTW 21%</name><shortname>VH 21%</shortname><accounts><account><dim1>1530</dim1>' +
	'<groupcountry>NL</groupcountry><group>NL1A</group><percentage>100</percentage>' +
	'<linetype>vat</linetype></account></accounts></percentage></percentages></vat>';

const INPUT: VatCodeInput = {
	code: 'VH',
	name: 'BTW 21%',
	shortName: 'VH 21%',
	type: 'sales',
	percentages: [
		{
			from: '2026-01-01',
			percentage: '21',
			shortName: 'VH 21%',
			accounts: [{ generalLedgerAccount: '1530', vatGroup: { country: 'NL', group: 'NL1A' } }],
		},
	],
};

describe('vatCodes', () => {
	it('searches VAT codes with the Finder', async () => {
		const { vatCodes, requests } = client(xmlResponse(finderVatCodes));

		const page = await vatCodes.search('V*').vatType('sales').limit(10).get();

		expect(requests[0]?.body).toContain('<type>VAT</type>');
		expect(requests[0]?.body).toContain('<pattern>V*</pattern>');
		expect(requests[0]?.body).toMatch(/<string>vattype<\/string>\s*<string>sales<\/string>/);
		expect(page.items).toEqual([
			{ company, code: 'VH', name: 'BTW Hoog' },
			{ company, code: 'VL', name: 'BTW 9%' },
		]);
	});

	it('reads a VAT code with its percentages', async () => {
		const { vatCodes, requests } = client(xmlResponse(read));

		const vh = await vatCodes.get('VH');

		expect(processXmlRequest(requests[0]?.body)).toBe(READ_REQUEST);
		expect(vh).toMatchObject({
			company,
			code: 'VH',
			name: 'BTW Hoog',
			shortName: 'V Hoog',
			type: 'sales',
			status: 'active',
			uid: '1dc16239-0000-4a72-946f-b6a15c810c5c',
			created: '2004-10-27T10:13:42',
			modified: '2004-10-27T10:13:42',
			touched: 0,
			modifiedBy: 'SUPER',
		});
		expect(vh.percentages[0]).toEqual({
			from: '2000-01-01',
			percentage: '19',
			name: 'BTW 19%',
			shortName: 'V 19%',
			status: 'active',
			inUse: true,
			created: '2010-12-14T18:28:56',
			createdBy: 'TWINFIELD',
			discountAccount: null,
			writeOffAccount: null,
			accounts: [
				{
					id: 1,
					lineType: 'vat',
					generalLedgerAccount: {
						code: '16615',
						name: 'BTW over leveringen / diensten belast met BTW hoog',
						shortName: null,
					},
					vatGroup: {
						country: { code: 'NL', name: 'Nederland', shortName: null },
						group: { code: 'NL1A', name: 'Leveringen/Diensten belast met hoog %', shortName: 'L/D Hoog' },
					},
					share: '100',
				},
			],
		});
		expect(vh.percentages[1]?.percentage).toBe('21');
	});

	it('finds the percentage of a date and calculates the VAT', async () => {
		const vh = await vatCode(read);

		expect(vatPercentageOn(vh, '2000-01-01')?.percentage).toBe('19');
		expect(vatPercentageOn(vh, '2012-09-30T23:59:00')?.percentage).toBe('19');
		expect(vatPercentageOn(vh, '2012-10-01')?.percentage).toBe('21');
		expect(vatPercentageOn(vh, '1999-12-31')).toBeUndefined();
		expect(latestVatPercentage(vh).percentage).toBe('21');
		expect(vatOn(vh, '100.00', '2026-03-15')).toBe('21.00');
		expect(vatOn(vh, '100', '2011-01-01')).toBe('19.00');
		expect(() => vatOn(vh, '100', '1999-01-01')).toThrow(
			new RangeError('VAT code VH has no percentage on 1999-01-01: the first is from 2000-01-01.'),
		);
		expect(() => vatPercentageOn(vh, '15-03-2026')).toThrow(TypeError);
	});

	it('reads a reverse charge VAT code', async () => {
		const vatCodeRead = await vatCode(readReverseCharge);
		const accounts = vatCodeRead.percentages[1]?.accounts ?? [];

		expect(accounts.map((account) => [account.id, account.share, account.vatGroup?.group.code])).toEqual([
			[1, '-100', 'NL4B'],
			[2, '100', 'NL5B'],
		]);
	});

	it('reads a VAT code without short name and VAT group', async () => {
		const vz = await vatCode(readWithoutGroup);

		expect(vz.type).toBe('purchase');
		expect(vz.shortName).toBeNull();
		expect(vz.percentages[0]?.accounts[0]?.vatGroup).toBeNull();
		expect(latestVatPercentage(vz).percentage).toBe('0');
	});

	it('reads a hidden VAT code and responses without the discount and write-off accounts', async () => {
		const hidden = await vatCode(
			replaced(
				replaced(read, '<vat status="active"', '<vat status="hide"'),
				/&lt;discountaccount.*?&lt;\/writeoffaccount&gt;/g,
				'<discountaccount name="Korting" shortname="">1650</discountaccount>',
			),
		);

		expect(hidden.status).toBe('hidden');
		expect(hidden.percentages[0]?.discountAccount).toEqual({ code: '1650', name: 'Korting', shortName: null });
		expect(hidden.percentages[0]?.writeOffAccount).toBeNull();
	});

	it('throws not found', async () => {
		const { vatCodes } = client(xmlResponse(notFound));

		const error = await vatCodes.get('VX').catch((error: unknown) => error);

		expect(error).toBeInstanceOf(VatCodeNotFoundError);
		expect(error).toMatchObject({
			vatCode: 'VX',
			reason: 'Btw-code VX bestaat niet.',
			message: 'VAT code VX not found: Btw-code VX bestaat niet.',
		});
		expect((error as Error).cause).toBeInstanceOf(ProcessXmlError);
	});

	it('finds a VAT code, or undefined', async () => {
		expect((await client(xmlResponse(read)).vatCodes.find('VH'))?.code).toBe('VH');
		expect(await client(xmlResponse(notFound)).vatCodes.find('VX')).toBeUndefined();
	});

	it.each([
		['unknown type', '<type>sales</type>', '<type>both</type>', 'vat/type is "both"'],
		['unknown status', '<vat status="active"', '<vat status="archived"', 'vat/@status is "archived"'],
		['empty name', '<name>BTW Hoog</name>', '<name></name>', 'vat/name is empty'],
		['missing uid', '<uid>1dc16239-0000-4a72-946f-b6a15c810c5c</uid>', '', 'uid'],
		['negative touched', '<touched>0</touched>', '<touched>-1</touched>', 'expected 0 or more'],
		['percentage with comma', '<percentage>21.0000', '<percentage>21,0000', 'is "21,0000'],
		['percentage above 100', '<percentage>21.0000', '<percentage>121.0000', 'must be 0 to 100, 121 given'],
		['invalid date', '<date>20121001', '<date>2012-10-01', 'expected a date yyyymmdd'],
		['same date twice', '<date>20121001', '<date>20000101', 'VAT code VH has two percentages from 2000-01-01.'],
		['missing inuse', ' inuse="true"><date>20121001', '><date>20121001', '@inuse is missing'],
		['unknown line type', '<linetype>vat', '<linetype>total', 'linetype is "total"'],
		['share above 100', '<percentage>100.0', '<percentage>200.0', 'must be -100 to 100 percent, 200 given'],
		['share with comma', '<percentage>100.0', '<percentage>100,0', 'is "100,0"'],
		['account without id', '<account id="1">', '<account>', '@id is missing'],
		['account without ledger', '>16615</dim1>', '></dim1>', 'expected a general ledger account'],
		[
			'group without country',
			'<groupcountry name="Nederland" shortname="">NL</groupcountry>',
			'<groupcountry />',
			'A VAT group needs both a country and a group code.',
		],
	])('throws on an unexpected response: %s', async (_name, search, replace, message) => {
		const { vatCodes } = client(xmlResponse(replaced(read, search, replace)));

		const error = await vatCodes.get('VH').catch((error: unknown) => error);

		expect(error).toBeInstanceOf(UnexpectedResponseError);
		expect((error as Error).message).toContain(message);
	});

	it('throws on a response without accounts or percentages', async () => {
		const noAccounts = replaced(read, /&lt;accounts&gt;.*?&lt;\/accounts&gt;/g, '<accounts></accounts>');
		const noPercentages = replaced(read, /&lt;percentages&gt;.*&lt;\/percentages&gt;/, '<percentages></percentages>');

		await expect(client(xmlResponse(noAccounts)).vatCodes.get('VH')).rejects.toThrow('at least one account');
		await expect(client(xmlResponse(noPercentages)).vatCodes.get('VH')).rejects.toThrow(
			'VAT code VH must have at least one percentage.',
		);
	});

	it('saves and reads back', async () => {
		const { vatCodes, requests } = client(xmlResponse(save), xmlResponse(read));

		const saved = await vatCodes.save(INPUT);

		expect(saved.name).toBe('BTW Hoog');
		expect(requests).toHaveLength(2);
		expect(processXmlRequest(requests[0]?.body)).toBe(SAVE_REQUEST);
		expect(processXmlRequest(requests[1]?.body)).toBe(READ_REQUEST);
	});

	it('throws the refusal with the messages per element', async () => {
		const { vatCodes } = client(xmlResponse(saveError));

		const error = await vatCodes.save(INPUT).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as ProcessXmlError).result.errors()[0]?.text).toBe('Grootboekrekening 9999 bestaat niet.');
	});

	it('creates a new code after checking it does not exist', async () => {
		const { vatCodes, requests } = client(xmlResponse(notFound), xmlResponse(save), xmlResponse(read));

		await vatCodes.create(INPUT);

		expect(requests).toHaveLength(3);
		expect(processXmlRequest(requests[1]?.body)).toBe(SAVE_REQUEST);
	});

	it('refuses to create an existing code', async () => {
		const { vatCodes, requests } = client(xmlResponse(read));

		const error = await vatCodes.create(INPUT).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(VatCodeAlreadyExistsError);
		expect(error).toMatchObject({ vatCode: 'VH', message: 'VAT code VH already exists.' });
		expect(requests).toHaveLength(1);
	});

	it('updates: reads first and keeps what is left out', async () => {
		const { vatCodes, requests } = client(xmlResponse(read), xmlResponse(save), xmlResponse(read));

		await vatCodes.update('VH', { name: 'BTW hoog tarief', shortName: null });

		const request = processXmlRequest(requests[1]?.body);

		expect(request).toContain('<name>BTW hoog tarief</name><shortname/><type>sales</type>');
		expect(request).toContain('<date>20000101</date><percentage>19</percentage><name>BTW 19%</name>');
		expect(request).toContain('<date>20121001</date><percentage>21</percentage><name>BTW 21%</name>');
	});

	it('update throws not found without saving', async () => {
		const { vatCodes, requests } = client(xmlResponse(notFound));

		await expect(vatCodes.update('VX', { name: 'Missing' })).rejects.toBeInstanceOf(VatCodeNotFoundError);
		expect(requests).toHaveLength(1);
	});

	it('deletes, or hides a VAT code in use', async () => {
		const { vatCodes, requests } = client(xmlResponse(deleted));

		expect(await vatCodes.delete('VH')).toBe('deleted');
		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<vat status="deleted"><office>1000</office><code>VH</code></vat>',
		);
		expect(await client(xmlResponse(deleteHidden)).vatCodes.delete('VH')).toBe('hidden');
		await expect(client(xmlResponse(notFound)).vatCodes.delete('VX')).rejects.toBeInstanceOf(VatCodeNotFoundError);
		await expect(client(xmlResponse(activate)).vatCodes.delete('VH')).rejects.toThrow(
			new UnexpectedResponseError('VAT code VH is still active after deleting it.'),
		);
	});

	it('activates', async () => {
		const { vatCodes, requests } = client(xmlResponse(activate));

		await vatCodes.activate('VH');

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<vat status="active"><office>1000</office><code>VH</code></vat>',
		);
	});

	it('requires a company', async () => {
		const vatCodes = new Twinfield({ tokens: staticTokens(), fetch: mockFetch().fetch }).vatCodes;

		await expect(vatCodes.get('VH')).rejects.toThrow(
			new CompanyError("VAT codes belong to a company: use company('1000') first."),
		);
	});

	it('rethrows other errors from find', async () => {
		const { vatCodes } = client(xmlResponse(saveError));

		await expect(vatCodes.find('VH')).rejects.toBeInstanceOf(ProcessXmlError);
	});
});

describe('VAT code input', () => {
	it('round trips a read VAT code', async () => {
		const { vatCodes, requests } = client(xmlResponse(readReverseCharge), xmlResponse(save), xmlResponse(read));

		await vatCodes.save(vatCodeInput(await vatCodes.get('ICV-H')));

		const accounts =
			'<accounts><account><dim1>16626</dim1><groupcountry>NL</groupcountry><group>NL4B</group>' +
			'<percentage>-100</percentage><linetype>vat</linetype></account>' +
			'<account><dim1>16627</dim1><groupcountry>NL</groupcountry><group>NL5B</group>' +
			'<percentage>100</percentage><linetype>vat</linetype></account></accounts>';

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<vat><office>1000</office><code>ICV-H</code><name>IC verwervingen binnnen EU</name>' +
				'<shortname>ICV Hoog</shortname><type>sales</type><percentages>' +
				'<percentage><date>20100101</date><percentage>19</percentage><name>IC verwervingen binnnen EU</name>' +
				`<shortname>ICV 19%</shortname>${accounts}</percentage>` +
				'<percentage><date>20121001</date><percentage>21</percentage><name>IC verwervingen binnnen EU</name>' +
				`<shortname>ICV 21%</shortname>${accounts}</percentage></percentages></vat>`,
		);
	});

	it('sends defaults: the name of the VAT code, share 100, no VAT group, sorted percentages', async () => {
		const { vatCodes, requests } = client(xmlResponse(save), xmlResponse(read));

		await vatCodes.save({
			code: 'VL',
			name: 'BTW laag',
			type: 'sales',
			percentages: [
				{ from: '2019-01-01', percentage: '9', accounts: [{ generalLedgerAccount: '1531' }] },
				{
					from: '2000-01-01',
					percentage: '6.000',
					accounts: [{ generalLedgerAccount: '4300', lineType: 'detail', share: '30' }],
				},
			],
		});

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<vat><office>1000</office><code>VL</code><name>BTW laag</name><shortname/><type>sales</type>' +
				'<percentages><percentage><date>20000101</date><percentage>6</percentage><name>BTW laag</name>' +
				'<shortname/><accounts><account><dim1>4300</dim1><percentage>30</percentage>' +
				'<linetype>detail</linetype></account></accounts></percentage>' +
				'<percentage><date>20190101</date><percentage>9</percentage><name>BTW laag</name><shortname/>' +
				'<accounts><account><dim1>1531</dim1><percentage>100</percentage><linetype>vat</linetype></account>' +
				'</accounts></percentage></percentages></vat>',
		);
	});

	it('adds a new percentage with the accounts of the previous one', async () => {
		const input = vatCodeInput(await vatCode(readReverseCharge));
		const changed = withNewVatPercentage(input, { from: '2027-01-01', percentage: '22', name: 'ICV 22%' });
		const added = changed.percentages.at(-1);

		expect(changed.percentages).toHaveLength(3);
		expect(added).toEqual({
			from: '2027-01-01',
			percentage: '22',
			name: 'ICV 22%',
			shortName: 'ICV 21%',
			accounts: input.percentages[1]?.accounts,
		});
		expect(input.percentages).toHaveLength(2);
	});

	it('copies the earlier percentage and replaces one on the same date', async () => {
		const input = vatCodeInput(await vatCode(read));

		const between = withNewVatPercentage(input, { from: '2005-01-01', percentage: '20', shortName: null });
		expect(between.percentages.at(-1)).toMatchObject({ name: 'BTW 19%', shortName: null });

		const replacing = withNewVatPercentage(input, { from: '2012-10-01', percentage: '22' });
		expect(replacing.percentages.map((line) => line.percentage)).toEqual(['19', '22']);
		expect(() => withNewVatPercentage(input, { from: '2000-01-01', percentage: '20' })).toThrow(
			new RangeError(
				'VAT code VH has no percentage before 2000-01-01 to copy the accounts from: add it to percentages.',
			),
		);
	});

	const percentage = INPUT.percentages[0];

	it.each<[string, VatCodeInput, ErrorConstructor, string]>([
		['an invalid code', { ...INPUT, code: 'V H' }, TypeError, 'V H'],
		['an empty name', { ...INPUT, name: '' }, TypeError, 'VAT code name must not be empty.'],
		['a long name', { ...INPUT, name: 'x'.repeat(41) }, TypeError, 'VAT code name'],
		['a long short name', { ...INPUT, shortName: 'x'.repeat(21) }, TypeError, 'VAT code short name'],
		['no percentages', { ...INPUT, percentages: [] }, TypeError, 'VAT code VH needs at least one percentage.'],
		[
			'a percentage without accounts',
			{ ...INPUT, percentages: [{ from: '2026-01-01', percentage: '21', accounts: [] }] },
			TypeError,
			'VAT code VH: the percentage from 2026-01-01 needs at least one account.',
		],
		[
			'two percentages on a date',
			{ ...INPUT, percentages: [percentage, { ...percentage, from: '2026-01-01T00:00:00' }] as never },
			TypeError,
			'VAT code VH has two percentages from 2026-01-01.',
		],
		[
			'an invalid date',
			{ ...INPUT, percentages: [{ ...percentage, from: '01-01-2026' }] as never },
			TypeError,
			'Percentage from',
		],
		[
			'a rate above 100',
			{ ...INPUT, percentages: [{ ...percentage, percentage: '100.5' }] as never },
			RangeError,
			'A VAT percentage must be 0 to 100, 100.5 given.',
		],
		[
			'a rate with a comma',
			{ ...INPUT, percentages: [{ ...percentage, percentage: '21,5' }] as never },
			TypeError,
			'"21,5" is not a percentage',
		],
		[
			'a share above 100',
			{
				...INPUT,
				percentages: [{ ...percentage, accounts: [{ generalLedgerAccount: '1530', share: '-101' }] }] as never,
			},
			RangeError,
			'A VAT account share must be -100 to 100 percent, -101 given.',
		],
		[
			'a VAT group without country',
			{
				...INPUT,
				percentages: [
					{ ...percentage, accounts: [{ generalLedgerAccount: '1530', vatGroup: { country: '', group: 'NL1A' } }] },
				] as never,
			},
			TypeError,
			'A VAT group needs both a country and a group code.',
		],
	])('refuses %s without sending', async (_name, input, ErrorClass, message) => {
		const { vatCodes, requests } = client();

		const error = await vatCodes.create(input).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ErrorClass);
		expect((error as Error).message).toContain(message);
		expect(requests).toHaveLength(0);
	});
});

describe('percentages', () => {
	it.each([
		['21', '21'],
		['21.000000000', '21'],
		['100.0', '100'],
		['5.50', '5.5'],
		['0.000000000', '0'],
		['-0.0', '0'],
		['-100.0', '-100'],
		['0.000000001', '0.000000001'],
		['10', '10'],
		['007', '7'],
	])('normalises %s to %s', (input, expected) => {
		expect(toPercentage(input)).toBe(expected);
	});

	it.each(['5,5', '21%', '1e2', '0.0000000001', '', '+21'])('refuses "%s"', (input) => {
		expect(() => toPercentage(input)).toThrow(TypeError);
		expect(() => toPercentage(input)).toThrow('is not a percentage');
	});

	it.each([
		['21', '100.00', '21.00'],
		['21', '10.05', '2.11'],
		['21', '10.02', '2.10'],
		['9', '0.50', '0.05'],
		['21', '-10.05', '-2.11'],
		['0', '123.45', '0.00'],
		['5.5', '19.99', '1.10'],
		['-100', '21.00', '-21.00'],
		['21', '99999999999.99', '21000000000.00'],
	])('%s%% of %s is %s', (percentage, amount, expected) => {
		expect(applyPercentage(percentage, amount)).toBe(expected);
	});
});

describe('VAT code details (REST)', () => {
	it('gets a VAT code by id', async () => {
		const { vatCodes, requests } = client(json(detailsGet));

		const details = await vatCodes.getDetails('B88886C7-DE77-51C8-021C-D60E2FF53953');

		expect(requests[0]?.url).toBe(`${BASE}/b88886c7-de77-51c8-021c-d60e2ff53953`);
		expect(details).toEqual({
			company,
			id: 'b88886c7-de77-51c8-021c-d60e2ff53953',
			code: 'KST_QST',
			type: 'sales',
			name: 'Powwgh Jctufg PF',
			shortName: 'Euc OQX',
			invoiceText: null,
			translations: [],
			rates: [
				{
					id: 'cb5d87ac-6fb9-d683-e96e-000dc430d79e',
					name: 'Powwgh Jctufg PF',
					shortName: 'Euc OQX',
					startDate: '2008-11-30',
					percentage: '0',
					discountAccountId: null,
					writeOffAccountId: null,
					translations: [],
					allocationRules: [
						{
							id: 'bc173135-6fbb-cb40-35b8-7fe8ed9dfda8',
							isVatLine: true,
							percentage: '100',
							generalLedgerAccountId: 'd68597e8-0cba-c83a-ae07-cbb60c6e3ec7',
							costCenterId: null,
							vatGroupId: 'f8a32f9e-8cea-4aa0-a215-15a0971f807a',
						},
					],
					version: 1,
					createdAt: '2013-11-17T07:16:01.377Z',
					lastModifiedAt: '2013-11-17T07:16:01.377Z',
					modifiedBy: 'HXPEQ',
				},
			],
			version: 1,
			createdAt: '2010-01-22T21:50:21.52Z',
			lastModifiedAt: '2010-01-22T21:50:21.52Z',
			modifiedBy: 'HXPEQ',
		});
	});

	it('searches VAT codes and finds the rate on a date', async () => {
		const { vatCodes, requests } = client(json(detailsList));

		const page = await vatCodes.searchDetails('D*').type('sales').orderByCode().get();
		const dob = page.items.find((item) => item.code === 'DOB-L');

		expect(requests[0]?.url).toBe(`${BASE}?searchPattern=D*&type=sales&orderBy=code&asc=true`);
		expect(page.total).toBe(12);
		expect(dob === undefined ? undefined : vatRateOn(dob, '2010-01-01')?.percentage).toBe('19');
		expect(dob === undefined ? undefined : vatRateOn(dob, '2026-01-01')?.percentage).toBe('21');
		expect(dob === undefined ? undefined : vatRateOn(dob, '2000-01-01')).toBeUndefined();
	});

	it('sorts by name and type, and searches all without pattern', async () => {
		const { vatCodes, requests } = client(json(detailsList));

		await vatCodes.searchDetails().orderByName(false).orderByType().get();

		expect(requests[0]?.url).toBe(`${BASE}?orderBy=type&asc=true`);
	});

	it('refuses a percentage with too many decimals', async () => {
		const { vatCodes } = client(json(detailsGet.replace('"percent": 0.000000000', '"percent": 33.3333333333')));

		await expect(vatCodes.getDetails('b88886c7-de77-51c8-021c-d60e2ff53953')).rejects.toThrow(UnexpectedResponseError);
	});
});
