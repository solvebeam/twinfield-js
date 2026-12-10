import read from '@solvebeam/twinfield-fixtures/soap/dimension-type-read.xml?raw';
import readAst from '@solvebeam/twinfield-fixtures/soap/dimension-type-read-ast.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/dimension-type-read-not-found.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/dimension-type-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/dimension-type-save-error.xml?raw';
import finderTypes from '@solvebeam/twinfield-fixtures/soap/finder-dimension-types.xml?raw';
import finderDeb from '@solvebeam/twinfield-fixtures/soap/finder-dimension-types-deb.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	codeMaskRegExp,
	DimensionTypeNotFoundError,
	matchesCodeMask,
	ProcessXmlError,
	Twinfield,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { twinfield, types: twinfield.company('1000').dimensionTypes, requests };
}

const company = { organisation, code: '1000' };

describe('dimensionTypes', () => {
	it('searches dimension types with the Finder', async () => {
		const { types, requests } = client(xmlResponse(finderTypes));

		const page = await types.search().financialLevel(2).get();

		expect(requests[0]?.body).toContain('<type>DMT</type>');
		expect(requests[0]?.body).toContain('<string>finlevel</string><string>2</string>');
		expect(page.totalRows).toBe(8);
		expect(page.items[0]).toEqual({ company, code: 'ACT', name: 'Activiteiten' });
		expect(page.items[6]).toEqual({ company, code: 'PNL', name: 'Winst & verlies' });
	});

	it('checks whether a dimension type exists', async () => {
		const { types, requests } = client(xmlResponse(finderDeb), xmlResponse(finderDeb));

		await expect(types.exists('DEB')).resolves.toBe(true);
		await expect(types.exists('DE')).resolves.toBe(false);
		expect(requests[0]?.body).toContain('<field>1</field>');
	});

	it('reads a dimension type', async () => {
		const { types, requests } = client(xmlResponse(read));

		const type = await types.get('DEB');

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<dimensiontype><office>1000</office><code>DEB</code></dimensiontype>',
		);
		expect(type).toEqual({
			company,
			code: 'DEB',
			name: 'Debiteuren',
			shortName: 'Debiteuren',
			mask: '1[0-9][0-9][0-9]',
			levels: { financial: 2, time: 0, fixedAssets: 0, invoices: 0 },
			addressLabels: {
				field1: 'Tav',
				field2: 'Adres',
				field3: 'Postadres',
				field4: 'BTW nummer',
				field5: 'KVK nummer',
				field6: null,
			},
			touched: 1,
		});
		expect(matchesCodeMask(type.mask, '1010')).toBe(true);
	});

	it('reads a type without short name or address labels', async () => {
		const { types } = client(xmlResponse(readAst));

		const type = await types.get('AST');

		expect(type.shortName).toBeNull();
		expect(type.levels).toEqual({ financial: 3, time: 0, fixedAssets: 1, invoices: 0 });
		expect(Object.values(type.addressLabels)).toEqual([null, null, null, null, null, null]);
	});

	it('throws DimensionTypeNotFoundError for an unknown code, and find() gives undefined', async () => {
		const { types } = client(xmlResponse(notFound), xmlResponse(notFound));

		const error = await types.get('XYZ').catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(DimensionTypeNotFoundError);
		expect(error).toMatchObject({
			dimensionTypeCode: 'XYZ',
			reason: 'Dimensietype XYZ bestaat niet.',
			message: 'Dimension type XYZ not found: Dimensietype XYZ bestaat niet.',
		});
		expect(error).toHaveProperty('cause.name', 'ProcessXmlError');
		await expect(types.find('XYZ')).resolves.toBeUndefined();
	});

	it('updates a dimension type, keeping what is left out', async () => {
		const { types, requests } = client(xmlResponse(read), xmlResponse(save));

		const type = await types.update('DEB', {
			name: 'Klanten',
			mask: '1[0-9][0-9][0-9][0-9]',
			addressLabels: { field1: '', field6: 'IBAN' },
		});

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimensiontype><office>1000</office><code>DEB</code><name>Klanten</name>' +
				'<mask>1[0-9][0-9][0-9][0-9]</mask><address><label1/><label2>Adres</label2>' +
				'<label3>Postadres</label3><label4>BTW nummer</label4><label5>KVK nummer</label5>' +
				'<label6>IBAN</label6></address></dimensiontype>',
		);
		expect(type).toMatchObject({ name: 'Klanten', touched: 2, addressLabels: { field6: 'IBAN' } });
	});

	it('sends the current values for an empty update', async () => {
		const { types, requests } = client(xmlResponse(read), xmlResponse(read));

		await types.update('DEB', {});

		expect(processXmlRequest(requests[1]?.body)).toContain(
			'<name>Debiteuren</name><mask>1[0-9][0-9][0-9]</mask><address><label1>Tav</label1>',
		);
		expect(processXmlRequest(requests[1]?.body)).toContain('<label6/>');
	});

	it('checks the changes before saving', async () => {
		const { types, requests } = client(xmlResponse(read), xmlResponse(read), xmlResponse(read), xmlResponse(read));

		await expect(types.update('DEB', { name: '' })).rejects.toThrow('Dimension type name must not be empty.');
		await expect(types.update('DEB', { name: 'x'.repeat(41) })).rejects.toThrow(/at most 40 characters/);
		await expect(types.update('DEB', { mask: '' })).rejects.toThrow('Code mask must not be empty; use * for any code.');
		await expect(types.update('DEB', { addressLabels: { field3: 'x'.repeat(21) } })).rejects.toThrow(
			/Address label 3 must be at most 20 characters/,
		);
		expect(requests).toHaveLength(4);
	});

	it('throws the ProcessXmlError when Twinfield refuses an update', async () => {
		const { types } = client(xmlResponse(read), xmlResponse(saveError));

		const error = await types
			.update('DEB', { addressLabels: { field6: 'Een veel te lang' } })
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect(error).toHaveProperty('message', 'dimensiontype/address/label6: Label is te lang.');
	});

	it('needs a company', async () => {
		const { fetch } = mockFetch();
		const types = new Twinfield({ tokens: staticTokens(), fetch }).dimensionTypes;

		await expect(types.get('DEB')).rejects.toThrow(
			new CompanyError("Dimension types belong to a company: use company('1000') first."),
		);
	});
});

describe('matchesCodeMask', () => {
	it.each([
		['1[0-9][0-9][0-9]', '1010', true],
		['1[0-9][0-9][0-9]', '10100', false],
		['1[0-9][0-9][0-9]', '2000', false],
		['P[0-9][0-9][0-9][0-9]', 'P0001', true],
		['P[0-9][0-9][0-9][0-9]', 'p0001', false],
		['*', 'ANYTHING-1', true],
		['A*', 'A001', true],
		['A*', 'B001', false],
		['1####', '12345', true],
		['1####', '1234A', false],
		['K?', 'K1', true],
		['[ABC]1', 'B1', true],
		['[ABC]1', 'D1', false],
		['[A-Z][0-9]', 'Q7', true],
		['1+.', '1+.', true],
		['1+', '11', false],
		['[1', '[1', true],
		['[A-]', '-', true],
		['[-A]', '-', true],
		['[^A]', '^', true],
		['[^A]', 'B', false],
		['A-B', 'A-B', true],
		['1', '1\n', false],
	])('mask %s and code %j: %s', (mask, code, matches) => {
		expect(matchesCodeMask(mask, code)).toBe(matches);
	});

	it('gives the mask as a regular expression', () => {
		expect(codeMaskRegExp('1[0-9]*').source).toBe('^1[0-9].*$');
	});
});
