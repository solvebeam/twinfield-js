import activate from '@solvebeam/twinfield-fixtures/soap/asset-method-activate.xml?raw';
import deleted from '@solvebeam/twinfield-fixtures/soap/asset-method-delete.xml?raw';
import deleteHidden from '@solvebeam/twinfield-fixtures/soap/asset-method-delete-hidden.xml?raw';
import read from '@solvebeam/twinfield-fixtures/soap/asset-method-read.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/asset-method-read-not-found.xml?raw';
import readPercentage from '@solvebeam/twinfield-fixtures/soap/asset-method-read-percentage.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/asset-method-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/asset-method-save-error.xml?raw';
import finderAssetMethods from '@solvebeam/twinfield-fixtures/soap/finder-asset-methods.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	AssetMethodAlreadyExistsError,
	AssetMethodNotFoundError,
	CompanyError,
	ProcessXmlError,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { assetMethods: twinfield.company('1000').classicAssetMethods, requests };
}

/** The fixture with `search` replaced, in the escaped XML of the SOAP envelope. */
function replaced(fixture: string, search: string, replace: string): string {
	const escapeXml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
	const result = fixture.replace(escapeXml(search), escapeXml(replace));

	expect(result).not.toBe(fixture);

	return result;
}

const company = { organisation, code: '1000' };

const READ_REQUEST = '<assetmethod><office>1000</office><code>MACHINE</code></assetmethod>';

describe('classicAssetMethods', () => {
	it('searches asset methods with the Finder', async () => {
		const { assetMethods, requests } = client(xmlResponse(finderAssetMethods));

		const page = await assetMethods.search('*').get();

		expect(requests[0]?.body).toContain('<type>ASM</type>');
		expect(page.items).toEqual([
			{ company, code: 'CARS', name: 'Cars reducing balance' },
			{ company, code: 'MACHINE', name: 'Machines 5 jaar lineair' },
		]);
	});

	it('reads a linear asset method', async () => {
		const { assetMethods, requests } = client(xmlResponse(read));

		const method = await assetMethods.get('MACHINE');

		expect(processXmlRequest(requests[0]?.body)).toBe(READ_REQUEST);
		expect(method).toEqual({
			company,
			code: 'MACHINE',
			name: 'Machines 5 jaar lineair',
			shortName: 'Machines',
			status: 'active',
			inUse: true,
			created: '2024-01-15T09:30:00',
			modified: '2025-03-14T09:30:15',
			touched: 3,
			modifiedBy: 'SUPER',
			calculationMethod: 'linear',
			periods: 60,
			percentage: null,
			depreciationStart: 'fromReconciliation',
			balanceAccounts: {
				purchaseValueGroup: null,
				purchaseValue: { code: '0501', name: 'Machines purchase value', shortName: null, dimensionType: 'BAS' },
				depreciationGroup: null,
				depreciation: {
					code: '0135',
					name: 'Machines cumulative depreciation',
					shortName: 'Cum. depr.',
					dimensionType: 'BAS',
				},
				assetsToActivate: { code: '1701', name: 'Assets to activate', shortName: null, dimensionType: 'BAS' },
				reconciliation: null,
				toBeInvoiced: { code: '1702', name: 'Disposals to be invoiced', shortName: null, dimensionType: 'BAS' },
			},
			profitLossAccounts: {
				depreciation: { code: '4730', name: 'Depreciation costs machines', shortName: null, dimensionType: 'PNL' },
				sales: { code: '4980', name: 'Book result fixed assets', shortName: null, dimensionType: 'PNL' },
				reconciliation: null,
			},
			freeTexts: [
				{ id: 1, type: 'text', label: 'Serial number' },
				{ id: 2, type: 'text', label: null },
				{ id: 3, type: 'text', label: null },
				{ id: 4, type: 'text', label: null },
				{ id: 5, type: 'text', label: null },
			],
		});
	});

	it('reads a percentage asset method with a group', async () => {
		const { assetMethods } = client(xmlResponse(readPercentage));

		const method = await assetMethods.get('CARS');

		expect(method).toMatchObject({
			inUse: false,
			shortName: null,
			calculationMethod: 'reducingBalance',
			percentage: '12.5',
			depreciationStart: 'fromPurchaseDate',
		});
		expect(method.balanceAccounts.purchaseValueGroup).toEqual({
			code: 'VEHICLES',
			name: 'Vehicles',
			shortName: 'Veh.',
			dimensionType: null,
		});
		expect(method.balanceAccounts.purchaseValue).toBeNull();
		expect(method.freeTexts[1]).toEqual({ id: 2, type: 'amount', label: 'Catalogue value' });
	});

	it('throws AssetMethodNotFoundError for an unknown code, and find() gives undefined', async () => {
		const { assetMethods } = client(xmlResponse(notFound), xmlResponse(notFound));

		const error = await assetMethods.get('M999').catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(AssetMethodNotFoundError);
		expect(error).toMatchObject({
			assetMethodCode: 'M999',
			reason: 'Methode M999 bestaat niet.',
			message: 'Asset method M999 not found: Methode M999 bestaat niet.',
		});
		await expect(assetMethods.find('M999')).resolves.toBeUndefined();
	});

	it.each([
		['<calcmethod>linear', '<calcmethod>yearly', 'assetmethod/calcmethod is "yearly"'],
		['from_reconciliation', 'from_tomorrow', 'assetmethod/depreciatereconciliation is "from_tomorrow"'],
		['status="active"', 'status="archived"', 'assetmethod/@status is "archived"'],
		['inuse="true" ', '', 'assetmethod/@inuse is missing'],
		['<percentage/>', '<percentage>12,5</percentage>', 'assetmethod/percentage is "12,5"'],
		['name="Machines purchase value"', 'name=""', 'assetmethod/balanceaccounts/purchasevalue/@name is empty'],
		['<freetext id="5" type="text"/>', '', 'freetexts has the fields 1, 2, 3, 4, expected 1 to 5'],
		['<freetext id="5" type="text"/>', '<freetext id="6" type="text"/>', 'freetext[5]/@id is "6"'],
		['<touched>3', '<touched>-1', 'assetmethod/touched is "-1"'],
	])('refuses a response with %s replaced', async (search, replace, message) => {
		const { assetMethods } = client(xmlResponse(replaced(read, search, replace)));

		const error = await assetMethods.get('MACHINE').catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(UnexpectedResponseError);
		expect((error as Error).message).toContain(message);
	});

	it('creates an asset method after checking the code is free, and reads it back', async () => {
		const { assetMethods, requests } = client(xmlResponse(notFound), xmlResponse(save), xmlResponse(read));

		const method = await assetMethods.create({
			code: 'MACHINE',
			name: 'Machines 5 jaar lineair',
			calculation: { method: 'linear', periods: 60 },
			depreciationStart: 'fromPurchaseDate',
			balanceAccounts: { purchaseValue: '0501', depreciation: '0135' },
			profitLossAccounts: { depreciation: '4730' },
			freeTexts: [{ id: 2, label: 'Catalogue value', type: 'amount' }],
		});

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<assetmethod><office>1000</office><code>MACHINE</code><name>Machines 5 jaar lineair</name><shortname/>' +
				'<calcmethod>linear</calcmethod><nrofperiods>60</nrofperiods>' +
				'<depreciatereconciliation>from_purchase_date</depreciatereconciliation>' +
				'<balanceaccounts><purchasevaluegroup/><purchasevalue>0501</purchasevalue><depreciationgroup/>' +
				'<depreciation>0135</depreciation><assetstoactivate/><reconciliation/><tobeinvoiced/></balanceaccounts>' +
				'<profitlossaccounts><depreciation>4730</depreciation><sales/><reconciliation/></profitlossaccounts>' +
				'<freetexts><freetext id="1" type="text"/><freetext id="2" type="amount">Catalogue value</freetext>' +
				'<freetext id="3" type="text"/><freetext id="4" type="text"/><freetext id="5" type="text"/></freetexts>' +
				'</assetmethod>',
		);
		expect(processXmlRequest(requests[2]?.body)).toBe(READ_REQUEST);
		expect(method.inUse).toBe(true);
	});

	it('does not overwrite an existing asset method', async () => {
		const { assetMethods, requests } = client(xmlResponse(read));

		await expect(assetMethods.create({ code: 'MACHINE', name: 'Machines' })).rejects.toThrow(
			new AssetMethodAlreadyExistsError('MACHINE'),
		);
		expect(requests).toHaveLength(1);
	});

	it('sends a percentage without number of periods, and nothing of the calculation when it is not set', async () => {
		const { assetMethods, requests } = client(
			xmlResponse(save),
			xmlResponse(read),
			xmlResponse(save),
			xmlResponse(read),
		);

		await assetMethods.save({
			code: 'CARS',
			name: 'Cars',
			calculation: { method: 'reducingBalance', percentage: '12.5' },
		});
		await assetMethods.save({ code: 'LAND', name: 'Land' });

		expect(processXmlRequest(requests[0]?.body)).toContain(
			'<shortname/><calcmethod>reducebalance</calcmethod><percentage>12.5</percentage><balanceaccounts>',
		);
		expect(processXmlRequest(requests[2]?.body)).toContain('<shortname/><balanceaccounts>');
	});

	it('checks the input before any request', async () => {
		const { assetMethods, requests } = client();

		await expect(assetMethods.create({ code: 'machine', name: 'Machines' })).rejects.toThrow(TypeError);
		await expect(assetMethods.create({ code: 'M', name: '' })).rejects.toThrow('Asset method name must not be empty.');
		await expect(
			assetMethods.create({ code: 'M', name: 'M', calculation: { method: 'linear', periods: 0 } }),
		).rejects.toThrow('Number of periods must be a whole number of 1 or more, 0 given.');
		await expect(
			assetMethods.create({ code: 'M', name: 'M', calculation: { method: 'linearPercentage', percentage: '12,5' } }),
		).rejects.toThrow(/Percentage must be a number above 0 and at most 100/);
		await expect(
			assetMethods.create({ code: 'M', name: 'M', calculation: { method: 'linearPercentage', percentage: '101' } }),
		).rejects.toThrow(/Percentage must be/);
		await expect(
			assetMethods.create({ code: 'M', name: 'M', balanceAccounts: { purchaseValue: '05 01' } }),
		).rejects.toThrow(TypeError);
		expect(requests).toHaveLength(0);
	});

	it('updates an asset method, keeping what is left out', async () => {
		const { assetMethods, requests } = client(xmlResponse(read), xmlResponse(save), xmlResponse(read));

		await assetMethods.update('MACHINE', {
			name: 'Machines',
			shortName: null,
			balanceAccounts: { assetsToActivate: null, reconciliation: '0502' },
			freeTexts: [{ id: 1, label: null }],
		});

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<assetmethod><office>1000</office><code>MACHINE</code><name>Machines</name><shortname/>' +
				'<calcmethod>linear</calcmethod><nrofperiods>60</nrofperiods>' +
				'<depreciatereconciliation>from_reconciliation</depreciatereconciliation>' +
				'<balanceaccounts><purchasevaluegroup/><purchasevalue>0501</purchasevalue><depreciationgroup/>' +
				'<depreciation>0135</depreciation><assetstoactivate/><reconciliation>0502</reconciliation>' +
				'<tobeinvoiced>1702</tobeinvoiced></balanceaccounts>' +
				'<profitlossaccounts><depreciation>4730</depreciation><sales>4980</sales><reconciliation/></profitlossaccounts>' +
				'<freetexts><freetext id="1" type="text"/><freetext id="2" type="text"/><freetext id="3" type="text"/>' +
				'<freetext id="4" type="text"/><freetext id="5" type="text"/></freetexts></assetmethod>',
		);
	});

	it('keeps the percentage and group of a percentage method on update', async () => {
		const { assetMethods, requests } = client(xmlResponse(readPercentage), xmlResponse(save), xmlResponse(read));

		await assetMethods.update('CARS', {});

		const request = processXmlRequest(requests[1]?.body);

		expect(request).toContain('<calcmethod>reducebalance</calcmethod><percentage>12.5</percentage>');
		expect(request).not.toContain('nrofperiods');
		expect(request).toContain('<purchasevaluegroup>VEHICLES</purchasevaluegroup>');
		expect(request).toContain('<freetext id="2" type="amount">Catalogue value</freetext>');
	});

	it('does not update an asset method that does not exist', async () => {
		const { assetMethods, requests } = client(xmlResponse(notFound));

		await expect(assetMethods.update('M999', { name: 'X' })).rejects.toThrow(AssetMethodNotFoundError);
		expect(requests).toHaveLength(1);
	});

	it('throws the ProcessXmlError when Twinfield refuses a save', async () => {
		const { assetMethods } = client(xmlResponse(saveError));

		const error = await assetMethods
			.save({ code: 'MACHINE', name: 'Machines', balanceAccounts: { purchaseValue: '9999' } })
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect(error).not.toBeInstanceOf(AssetMethodNotFoundError);
		expect((error as Error).message).toContain('Grootboekrekening 9999 bestaat niet.');
	});

	it('deletes, hides and activates an asset method', async () => {
		const { assetMethods, requests } = client(
			xmlResponse(deleted),
			xmlResponse(deleteHidden),
			xmlResponse(activate),
			xmlResponse(activate),
		);

		await expect(assetMethods.delete('MACHINE')).resolves.toBe('deleted');
		await expect(assetMethods.delete('MACHINE')).resolves.toBe('hidden');
		await assetMethods.activate('MACHINE');
		await expect(assetMethods.delete('MACHINE')).rejects.toThrow(
			new UnexpectedResponseError('Asset method MACHINE is still active after deleting it.'),
		);

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<assetmethod status="deleted"><office>1000</office><code>MACHINE</code></assetmethod>',
		);
		expect(processXmlRequest(requests[2]?.body)).toBe(
			'<assetmethod status="active"><office>1000</office><code>MACHINE</code></assetmethod>',
		);
	});

	it('throws AssetMethodNotFoundError when deleting an unknown asset method', async () => {
		const { assetMethods } = client(xmlResponse(notFound));

		await expect(assetMethods.delete('M999')).rejects.toThrow(AssetMethodNotFoundError);
	});

	it('needs a company', async () => {
		const { fetch } = mockFetch();
		const assetMethods = new Twinfield({ tokens: staticTokens(), fetch }).classicAssetMethods;

		await expect(assetMethods.get('MACHINE')).rejects.toThrow(
			new CompanyError("Asset methods belong to a company: use company('1000') first."),
		);
	});
});
