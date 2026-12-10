import finderFixedAssets from '@solvebeam/twinfield-fixtures/soap/finder-fixed-assets.xml?raw';
import activate from '@solvebeam/twinfield-fixtures/soap/fixed-asset-activate.xml?raw';
import deleted from '@solvebeam/twinfield-fixtures/soap/fixed-asset-delete.xml?raw';
import deleteHidden from '@solvebeam/twinfield-fixtures/soap/fixed-asset-delete-hidden.xml?raw';
import read from '@solvebeam/twinfield-fixtures/soap/fixed-asset-read.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/fixed-asset-read-not-found.xml?raw';
import readSold from '@solvebeam/twinfield-fixtures/soap/fixed-asset-read-sold.xml?raw';
import readToBeActivated from '@solvebeam/twinfield-fixtures/soap/fixed-asset-read-to-be-activated.xml?raw';
import readUnknownStatus from '@solvebeam/twinfield-fixtures/soap/fixed-asset-read-unknown-status.xml?raw';
import readWithoutMethod from '@solvebeam/twinfield-fixtures/soap/fixed-asset-read-without-method.xml?raw';
import readWrongType from '@solvebeam/twinfield-fixtures/soap/fixed-asset-read-wrong-type.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/fixed-asset-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/fixed-asset-save-error.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	ClassicFixedAssetLockedError,
	CompanyError,
	DimensionAlreadyExistsError,
	DimensionNotFoundError,
	ProcessXmlError,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { fixedAssets: twinfield.company('1000').classicFixedAssets, requests };
}

const company = { organisation, code: '1000' };

const general = { code: '00000', type: 'KPL', name: 'General' };

describe('classicFixedAssets', () => {
	it('searches fixed assets with the Finder', async () => {
		const { fixedAssets, requests } = client(xmlResponse(finderFixedAssets));

		const page = await fixedAssets.search().group('VEHICLES').get();

		expect(requests[0]?.body).toContain('<string>dimtype</string><string>AST</string>');
		expect(requests[0]?.body).toContain('<string>group</string><string>VEHICLES</string>');
		expect(page.items).toEqual([
			{ company, code: '60010', name: 'Delivery van' },
			{ company, code: '60011', name: 'Electric van & charger' },
		]);
	});

	it('reads an active fixed asset', async () => {
		const { fixedAssets, requests } = client(xmlResponse(read));

		const asset = await fixedAssets.get('60010');

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<read><type>dimensions</type><office>1000</office><dimtype>AST</dimtype><code>60010</code></read>',
		);
		expect(asset).toMatchObject({
			company,
			code: '60010',
			uid: 'a3b86cfc-62ed-44cf-b1fe-bfb1ddb30e37',
			name: 'Delivery van',
			status: 'active',
			inUse: true,
			touched: 3,
			modified: '2026-10-15T09:30:15',
			costCenter: general,
			vatCode: null,
			groups: ['VEHICLES'],
			assetStatus: 'active',
			method: { code: '5YVEH', name: '5 years linear - vehicles', shortName: '5YVEH' },
			periods: 60,
			periodsInherited: false,
			percentage: null,
			residualValue: '2500.00',
			stopValue: '0.00',
			depreciateFrom: { year: 2026, number: 4 },
			lastDepreciation: { year: 2026, number: 9 },
			purchaseDate: '2026-03-15',
			sellDate: null,
			freeTexts: ['WDB9066331S123456', null, null, null, null],
			lockedFields: ['status', 'depreciateFrom', 'sellDate', 'transactionLines', 'lastDepreciation'],
		});
		expect(asset.transactionLines).toHaveLength(2);
		expect(asset.transactionLines[0]).toEqual({
			transactionType: 'INK',
			transactionTypeName: 'Purchase',
			number: 202600012,
			line: 2,
			amount: '42000.00',
			period: { year: 2026, number: 3 },
			dimensions: {
				1: { code: '0300', type: 'BAS', name: 'Investment vehicles' },
				2: general,
				3: { code: '60010', type: 'AST', name: 'Delivery van' },
			},
			inUse: true,
			checked: true,
			locked: true,
		});
	});

	it('reads assets that are sold, to be activated, or without method', async () => {
		const { fixedAssets } = client(
			xmlResponse(readSold),
			xmlResponse(readToBeActivated),
			xmlResponse(readWithoutMethod),
		);

		const sold = await fixedAssets.get('60001');
		const toBeActivated = await fixedAssets.get('60002');
		const withoutMethod = await fixedAssets.get('60020');

		expect(sold).toMatchObject({ assetStatus: 'sold', sellDate: '2024-09-12', groups: ['INV'] });
		expect(sold.transactionLines[0]?.period).toEqual({ year: 2017, number: 13 });
		expect(toBeActivated).toMatchObject({
			assetStatus: 'toBeActivated',
			percentage: '12.5',
			periods: 260,
			depreciateFrom: { year: 2015, number: 48 },
			freeTexts: ['SN-89377433', null, 'Kitchen', null, null],
			transactionLines: [],
		});
		expect(withoutMethod).toMatchObject({
			method: null,
			periods: null,
			periodsInherited: true,
			depreciateFrom: null,
			purchaseDate: null,
			groups: [],
			lockedFields: ['status', 'sellDate'],
		});
	});

	it('refuses a response of another type or with an unknown asset status', async () => {
		const { fixedAssets } = client(xmlResponse(readWrongType), xmlResponse(readUnknownStatus));

		await expect(fixedAssets.get('60010')).rejects.toThrow(/dimension\/type is ".*", expected AST/);
		await expect(fixedAssets.get('60010')).rejects.toThrow(/dimension\/fixedassets\/status is ".*", expected one of/);
	});

	it('throws DimensionNotFoundError for an unknown code, and find() gives undefined', async () => {
		const { fixedAssets } = client(xmlResponse(notFound), xmlResponse(notFound));

		await expect(fixedAssets.get('69999')).rejects.toThrow(DimensionNotFoundError);
		await expect(fixedAssets.find('69999')).resolves.toBeUndefined();
	});

	it('saves a fixed asset with only the values that are set', async () => {
		const { fixedAssets, requests } = client(xmlResponse(save));

		const asset = await fixedAssets.save({
			name: 'Delivery van',
			method: '5YVEH',
			costCenter: '00000',
			purchaseDate: '2026-03-15',
			depreciateFrom: '2026/4',
		});

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<dimension><office>1000</office><type>AST</type><name>Delivery van</name>' +
				'<financials><substitutionlevel>2</substitutionlevel><substitutewith>00000</substitutewith></financials>' +
				'<fixedassets><method>5YVEH</method><beginperiod>2026/04</beginperiod>' +
				'<purchasedate>20260315</purchasedate></fixedassets></dimension>',
		);
		expect(asset).toMatchObject({
			code: '60011',
			assetStatus: 'toBeActivated',
			modified: null,
			costCenter: { code: '00000', type: null, name: 'General' },
			lockedFields: ['status', 'sellDate'],
		});
	});

	it('sends every field, and null as an empty element', async () => {
		const { fixedAssets, requests } = client(xmlResponse(save));

		await fixedAssets.save({
			code: '60011',
			name: 'Delivery van',
			vatCode: 'IH',
			residualValue: '2500',
			stopValue: '0',
			freeTexts: { 1: 'VIN', 3: null },
			periods: 60,
			percentage: '12.5',
			lastDepreciation: null,
			purchaseDate: null,
			groups: ['VEHICLES'],
		});

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<dimension><office>1000</office><type>AST</type><code>60011</code><name>Delivery van</name>' +
				'<financials><vatcode>IH</vatcode></financials>' +
				'<fixedassets><residualvalue>2500.00</residualvalue><stopvalue>0.00</stopvalue>' +
				'<purchasedate/><freetext1>VIN</freetext1><freetext3/><nrofperiods>60</nrofperiods>' +
				'<percentage>12.5</percentage><lastdepreciation/></fixedassets>' +
				'<groups><group>VEHICLES</group></groups></dimension>',
		);
	});

	it('throws the ProcessXmlError when Twinfield refuses a save', async () => {
		const { fixedAssets } = client(xmlResponse(saveError));

		const error = await fixedAssets.save({ name: 'Van', method: 'NOPE' }).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as Error).message).toContain('Afschrijvingsmethode NOPE bestaat niet.');
	});

	it('creates without code in one request, and with a code after checking it is free', async () => {
		const { fixedAssets, requests } = client(xmlResponse(save), xmlResponse(notFound), xmlResponse(save));

		await fixedAssets.create({ name: 'Delivery van' });
		await fixedAssets.create({ code: '60011', name: 'Delivery van' });

		expect(requests).toHaveLength(3);
		expect(processXmlRequest(requests[2]?.body)).toMatch(/^<dimension>/);
	});

	it('does not overwrite an existing fixed asset', async () => {
		const { fixedAssets, requests } = client(xmlResponse(read));

		await expect(fixedAssets.create({ code: '60010', name: 'Van' })).rejects.toThrow(
			new DimensionAlreadyExistsError('AST', '60010'),
		);
		expect(requests).toHaveLength(1);
	});

	it('checks the input before any request', async () => {
		const { fixedAssets, requests } = client();

		await expect(fixedAssets.create({ name: '' })).rejects.toThrow('Fixed asset name must not be empty.');
		await expect(fixedAssets.create({ name: 'x'.repeat(81) })).rejects.toThrow(/at most 80 characters/);
		await expect(fixedAssets.create({ name: 'Van', residualValue: '-1' })).rejects.toThrow(
			'Residual value must not be negative, -1.00 given.',
		);
		await expect(fixedAssets.create({ name: 'Van', periods: 0 })).rejects.toThrow(
			'Number of periods must be a whole number of 1 or more, 0 given.',
		);
		await expect(fixedAssets.create({ name: 'Van', percentage: '120' })).rejects.toThrow(/Percentage must be/);
		await expect(fixedAssets.create({ name: 'Van', purchaseDate: '15-03-2026' })).rejects.toThrow(
			/Purchase date must be a date yyyy-mm-dd/,
		);
		await expect(fixedAssets.create({ name: 'Van', depreciateFrom: '2026' })).rejects.toThrow(RangeError);
		await expect(fixedAssets.create({ name: 'Van', groups: ['vehicles'] })).rejects.toThrow(TypeError);
		expect(requests).toHaveLength(0);
	});

	it('updates a fixed asset with only the changes', async () => {
		const { fixedAssets, requests } = client(xmlResponse(read), xmlResponse(save));

		await fixedAssets.update('60010', { residualValue: '1000.00', freeTexts: { 2: 'Blue' } });

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimension><office>1000</office><type>AST</type><code>60010</code><name>Delivery van</name>' +
				'<fixedassets><residualvalue>1000.00</residualvalue><freetext2>Blue</freetext2></fixedassets></dimension>',
		);
	});

	it('refuses to change a locked setting, before anything is sent', async () => {
		const { fixedAssets, requests } = client(xmlResponse(read), xmlResponse(read));

		const error = await fixedAssets
			.update('60010', { residualValue: '1.00', depreciateFrom: '2026/05' })
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ClassicFixedAssetLockedError);
		expect(error).toMatchObject({ fixedAssetCode: '60010', field: 'depreciateFrom' });
		await expect(fixedAssets.update('60010', { lastDepreciation: null })).rejects.toThrow(
			/The lastDepreciation of fixed asset 60010 is locked/,
		);
		expect(requests).toHaveLength(2);
	});

	it('does not update a fixed asset that does not exist', async () => {
		const { fixedAssets, requests } = client(xmlResponse(notFound));

		await expect(fixedAssets.update('69999', { name: 'Van' })).rejects.toThrow(DimensionNotFoundError);
		expect(requests).toHaveLength(1);
	});

	it('deletes, hides and activates a fixed asset', async () => {
		const { fixedAssets, requests } = client(
			xmlResponse(deleted),
			xmlResponse(deleteHidden),
			xmlResponse(activate),
			xmlResponse(activate),
		);

		await expect(fixedAssets.delete('60010')).resolves.toBe('deleted');
		await expect(fixedAssets.delete('60010')).resolves.toBe('hidden');
		await fixedAssets.activate('60010');
		await expect(fixedAssets.delete('60010')).rejects.toThrow(
			new UnexpectedResponseError('Fixed asset 60010 is still active after deleting it.'),
		);
		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<dimension status="deleted"><office>1000</office><type>AST</type><code>60010</code></dimension>',
		);
	});

	it('needs a company', async () => {
		const { fetch } = mockFetch();
		const fixedAssets = new Twinfield({ tokens: staticTokens(), fetch }).classicFixedAssets;

		await expect(fixedAssets.get('60010')).rejects.toThrow(
			new CompanyError("Fixed assets belong to a company: use company('1000') first."),
		);
	});
});
