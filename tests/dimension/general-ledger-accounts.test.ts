import finderAccounts from '@solvebeam/twinfield-fixtures/soap/finder-general-ledger-accounts.xml?raw';
import finderHidden from '@solvebeam/twinfield-fixtures/soap/finder-general-ledger-accounts-hidden.xml?raw';
import deleteHidden from '@solvebeam/twinfield-fixtures/soap/general-ledger-account-delete-hidden.xml?raw';
import typeMismatch from '@solvebeam/twinfield-fixtures/soap/general-ledger-account-read-account-type-mismatch.xml?raw';
import readBalanceSheet from '@solvebeam/twinfield-fixtures/soap/general-ledger-account-read-balance-sheet.xml?raw';
import readFull from '@solvebeam/twinfield-fixtures/soap/general-ledger-account-read-full.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/general-ledger-account-read-not-found.xml?raw';
import readProfitAndLoss from '@solvebeam/twinfield-fixtures/soap/general-ledger-account-read-profit-and-loss.xml?raw';
import unknownSubAnalysis from '@solvebeam/twinfield-fixtures/soap/general-ledger-account-read-unknown-subanalyse.xml?raw';
import wrongType from '@solvebeam/twinfield-fixtures/soap/general-ledger-account-read-wrong-type.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/general-ledger-account-save.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	DimensionAlreadyExistsError,
	DimensionNotFoundError,
	dimensionGroupValidation,
	dimensionTypeValidation,
	dimensionValidation,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch }).company('1000');

	return { accounts: twinfield.profitAndLossAccounts, balanceSheet: twinfield.balanceSheetAccounts, requests };
}

const company = { organisation, code: '1000' };

describe('general ledger accounts', () => {
	it('searches accounts, with the hidden status when asked', async () => {
		const { accounts, requests } = client(xmlResponse(finderAccounts), xmlResponse(finderHidden));

		const page = await accounts.search('8*').inCode().get();
		const hidden = await accounts.search().includeHidden().toArray();

		expect(requests[0]?.body).toContain('<string>dimtype</string><string>PNL</string>');
		expect(page.items).toEqual([
			{ company, code: '8000', name: 'Omzet', hidden: false },
			{ company, code: '8010', name: 'Omzet diensten', hidden: false },
		]);
		expect(hidden.map((account) => [account.code, account.hidden])).toEqual([
			['8000', false],
			['8090', true],
		]);
	});

	it('reads an account with all its settings', async () => {
		const { accounts, requests } = client(xmlResponse(readFull));

		const account = await accounts.get('8010');

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<read><type>dimensions</type><office>1000</office><dimtype>PNL</dimtype><code>8010</code></read>',
		);
		expect(account).toEqual({
			company,
			type: 'PNL',
			code: '8010',
			uid: '0b7c3e52-9a14-4d8b-a6f0-2e5d1c9b7a43',
			name: 'Omzet diensten',
			shortName: 'Diensten',
			status: 'active',
			inUse: false,
			behaviour: 'normal',
			touched: 3,
			modified: '2026-03-01T10:15:00',
			activeFrom: { year: 2026, number: 1 },
			activeUntil: { year: 2027, number: 12 },
			matchable: true,
			subAnalysis: 'required',
			vatCode: { code: 'VH', name: 'BTW 21%', shortName: 'VH', type: 'sales' },
			vatCodeFixed: true,
			childValidations: [
				{ type: 'type', level: 2, value: 'KPL' },
				{ type: 'code', level: 3, value: 'P0001' },
				{ type: 'group', level: 0, value: 'REVENUE' },
			],
			groups: ['REVENUE', 'SERVICES'],
		});
	});

	it('reads accounts without limits, VAT code or groups', async () => {
		const { accounts, balanceSheet } = client(xmlResponse(readProfitAndLoss), xmlResponse(readBalanceSheet));

		expect(await accounts.get('8000')).toMatchObject({
			shortName: null,
			activeFrom: null,
			activeUntil: null,
			matchable: false,
			subAnalysis: 'optional',
			vatCode: null,
			vatCodeFixed: false,
			groups: [],
		});
		expect(await balanceSheet.get('0200')).toMatchObject({ type: 'BAS', subAnalysis: 'required' });
	});

	it('refuses responses that do not fit the account type', async () => {
		const { accounts } = client(xmlResponse(wrongType), xmlResponse(typeMismatch), xmlResponse(unknownSubAnalysis));

		await expect(accounts.get('8000')).rejects.toThrow(
			new UnexpectedResponseError('dimension/type is "KPL", expected PNL.'),
		);
		await expect(accounts.get('8000')).rejects.toThrow(
			new UnexpectedResponseError('dimension/financials/accounttype is "balance", expected profitandloss.'),
		);
		await expect(accounts.get('8000')).rejects.toThrow(/financials\/subanalyse is "sometimes"/);
	});

	it('throws DimensionNotFoundError for an unknown account', async () => {
		const { accounts } = client(xmlResponse(notFound));

		await expect(accounts.get('9999')).rejects.toThrow(
			new DimensionNotFoundError('PNL', '9999', 'Dimensie 9999 bestaat niet.'),
		);
	});

	it('creates an account with only the values that are set', async () => {
		const { accounts, requests } = client(xmlResponse(notFound), xmlResponse(save));

		const account = await accounts.create({
			code: '8010',
			name: 'Omzet diensten',
			shortName: 'Diensten',
			subAnalysis: 'required',
			childValidations: [dimensionTypeValidation('KPL'), dimensionTypeValidation('KPL')],
			groups: ['REVENUE'],
		});

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimension><office>1000</office><type>PNL</type><code>8010</code><name>Omzet diensten</name>' +
				'<shortname>Diensten</shortname><financials><subanalyse>true</subanalyse><childvalidations>' +
				'<childvalidation type="type" level="2">KPL</childvalidation></childvalidations></financials>' +
				'<groups><group>REVENUE</group></groups></dimension>',
		);
		expect(account).toMatchObject({ code: '8010', modified: null, childValidations: [{ value: 'KPL' }] });
	});

	it('does not overwrite an existing account', async () => {
		const { accounts } = client(xmlResponse(readProfitAndLoss));

		await expect(accounts.create({ code: '8000', name: 'Omzet' })).rejects.toThrow(
			new DimensionAlreadyExistsError('PNL', '8000'),
		);
	});

	it('sends periods, VAT code and cleared values', async () => {
		const { accounts, requests } = client(xmlResponse(save));

		await accounts.save({
			code: '8010',
			name: 'Omzet diensten',
			shortName: null,
			activeFrom: '2026/01',
			activeUntil: null,
			matchable: true,
			vatCode: 'VH',
			vatCodeFixed: true,
			childValidations: [],
		});

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<dimension><office>1000</office><type>PNL</type><code>8010</code><name>Omzet diensten</name><shortname/>' +
				'<beginperiod>1</beginperiod><beginyear>2026</beginyear><endperiod>0</endperiod><endyear>0</endyear>' +
				'<financials><matchtype>matchable</matchtype><vatcode fixed="true">VH</vatcode><childvalidations/>' +
				'</financials></dimension>',
		);
	});

	it('updates an account with all current values and the changes', async () => {
		const { accounts, requests } = client(xmlResponse(readFull), xmlResponse(save));

		await accounts.update('8010', { name: 'Omzet advies', vatCode: null, groups: [] });

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimension><office>1000</office><type>PNL</type><code>8010</code><name>Omzet advies</name>' +
				'<shortname>Diensten</shortname><beginperiod>1</beginperiod><beginyear>2026</beginyear>' +
				'<endperiod>12</endperiod><endyear>2027</endyear><financials><matchtype>matchable</matchtype>' +
				'<subanalyse>true</subanalyse><vatcode fixed="false"/><childvalidations>' +
				'<childvalidation type="type" level="2">KPL</childvalidation>' +
				'<childvalidation type="code" level="3">P0001</childvalidation>' +
				'<childvalidation type="group" level="0">REVENUE</childvalidation></childvalidations></financials>' +
				'<groups/></dimension>',
		);
	});

	it('leaves out empty child validations and groups on update', async () => {
		const { accounts, requests } = client(xmlResponse(readProfitAndLoss), xmlResponse(save));

		await accounts.update('8000', { vatCode: 'VH' });

		const request = processXmlRequest(requests[1]?.body);

		expect(request).toContain('<vatcode fixed="false">VH</vatcode><childvalidations>');
		expect(request).not.toContain('<groups');
	});

	it('checks the input', async () => {
		const { accounts, requests } = client();

		await expect(accounts.save({ code: '8010', name: 'Omzet', vatCodeFixed: true })).rejects.toThrow(
			'A fixed VAT code needs a VAT code.',
		);
		await expect(accounts.save({ code: '8010', name: 'Omzet', shortName: 'x'.repeat(21) })).rejects.toThrow(
			/short name must be at most 20 characters/,
		);
		await expect(accounts.save({ code: '8010', name: 'Omzet', activeFrom: '2026-01' })).rejects.toThrow(RangeError);
		await expect(accounts.save({ code: '8010', name: 'Omzet', groups: ['revenue'] })).rejects.toThrow(TypeError);
		await expect(accounts.save({ code: '8010', name: '' })).rejects.toThrow('must not be empty');
		expect(requests).toHaveLength(0);
	});

	it('deletes an account in use by hiding it', async () => {
		const { accounts } = client(xmlResponse(deleteHidden));

		await expect(accounts.delete('8000')).resolves.toBe('hidden');
	});
});

describe('child validations', () => {
	it('builds validations with the right level', () => {
		expect(dimensionTypeValidation('PRJ')).toEqual({ type: 'type', level: 3, value: 'PRJ' });
		expect(dimensionTypeValidation('XYZ', 2)).toEqual({ type: 'type', level: 2, value: 'XYZ' });
		expect(dimensionValidation('00100', 2)).toEqual({ type: 'code', level: 2, value: '00100' });
		expect(dimensionGroupValidation('MARKETING')).toEqual({ type: 'group', level: 0, value: 'MARKETING' });
	});

	it('refuses invalid validations', () => {
		expect(() => dimensionTypeValidation('XYZ')).toThrow(/Unknown dimension type "XYZ"/);
		expect(() => dimensionValidation('00100', 0)).toThrow('only allowed for a dimension group');
		expect(() => dimensionValidation('00100', 5)).toThrow(
			'Child validation level must be a whole number from 0 to 4, 5 given.',
		);
		expect(() => dimensionGroupValidation('marketing')).toThrow(TypeError);
	});
});
