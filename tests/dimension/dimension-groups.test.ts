import deleted from '@solvebeam/twinfield-fixtures/soap/dimension-group-delete.xml?raw';
import deleteStillActive from '@solvebeam/twinfield-fixtures/soap/dimension-group-delete-still-active.xml?raw';
import emptied from '@solvebeam/twinfield-fixtures/soap/dimension-group-empty.xml?raw';
import read from '@solvebeam/twinfield-fixtures/soap/dimension-group-read.xml?raw';
import readDuplicate from '@solvebeam/twinfield-fixtures/soap/dimension-group-read-duplicate-dimension.xml?raw';
import readEmpty from '@solvebeam/twinfield-fixtures/soap/dimension-group-read-empty.xml?raw';
import readUnknownStatus from '@solvebeam/twinfield-fixtures/soap/dimension-group-read-unknown-status.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/dimension-group-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/dimension-group-save-error.xml?raw';
import finderGroups from '@solvebeam/twinfield-fixtures/soap/finder-dimension-groups.xml?raw';
import finderNl from '@solvebeam/twinfield-fixtures/soap/finder-dimension-groups-nl.xml?raw';
import finderNl2 from '@solvebeam/twinfield-fixtures/soap/finder-dimension-groups-nl-2.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	DimensionGroupAlreadyExistsError,
	DimensionGroupNotFoundError,
	ProcessXmlError,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { twinfield, groups: twinfield.company('1000').dimensionGroups, requests };
}

const company = { organisation, code: '1000' };

describe('dimensionGroups', () => {
	it('searches dimension groups with the Finder', async () => {
		const { groups, requests } = client(xmlResponse(finderGroups));

		const page = await groups.search().dimensionType('DEB').get();

		expect(requests[0]?.body).toContain('<type>GRP</type>');
		expect(requests[0]?.body).toContain('<string>dimtype</string><string>DEB</string>');
		expect(page.items).toEqual([
			{ company, code: 'KEY-ACCOUNTS', name: 'Key accounts' },
			{ company, code: 'NL-CUSTOMERS', name: 'Dutch customers & partners' },
		]);
	});

	it('checks whether a group exists by its exact code', async () => {
		const { groups } = client(xmlResponse(finderNl), xmlResponse(finderNl2));

		await expect(groups.exists('NL-CUSTOMERS')).resolves.toBe(true);
		await expect(groups.exists('NL-CUSTOMERS')).resolves.toBe(false);
	});

	it('reads a group after checking it exists', async () => {
		const { groups, requests } = client(xmlResponse(finderNl), xmlResponse(read));

		const group = await groups.get('NL-CUSTOMERS');

		expect(requests[0]?.body).toContain('<field>1</field>');
		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimensiongroup><office>1000</office><code>NL-CUSTOMERS</code></dimensiongroup>',
		);
		expect(group).toEqual({
			company,
			code: 'NL-CUSTOMERS',
			name: 'Dutch customers & partners',
			shortName: 'NL customers',
			status: 'active',
			touched: 4,
			dimensions: [
				{ type: 'DEB', code: '1000', name: 'Example customer' },
				{ type: 'DEB', code: '1001', name: 'Another customer' },
				{ type: 'KPL', code: '100', name: 'Sales & marketing' },
			],
		});
	});

	it('reads a group without short name or dimensions', async () => {
		const { groups } = client(xmlResponse(finderNl), xmlResponse(readEmpty));

		await expect(groups.get('NL-CUSTOMERS')).resolves.toMatchObject({ shortName: null, dimensions: [] });
	});

	it('never sends a request for a code that is not in the Finder: it would create the group', async () => {
		const { groups, requests } = client(xmlResponse(finderNl2), xmlResponse(finderNl2));

		const error = await groups.get('NL-CUSTOMERS').catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(DimensionGroupNotFoundError);
		expect(error).toMatchObject({
			dimensionGroupCode: 'NL-CUSTOMERS',
			message: 'Dimension group NL-CUSTOMERS not found.',
		});
		await expect(groups.find('NL-CUSTOMERS')).resolves.toBeUndefined();
		expect(requests).toHaveLength(2);
	});

	it('refuses a group with a dimension twice or an unknown status', async () => {
		const { groups } = client(
			xmlResponse(finderNl),
			xmlResponse(readDuplicate),
			xmlResponse(finderNl),
			xmlResponse(readUnknownStatus),
		);

		await expect(groups.get('NL-CUSTOMERS')).rejects.toThrow(UnexpectedResponseError);
		await expect(groups.get('NL-CUSTOMERS')).rejects.toThrow(
			'dimensiongroup/@status is "hide", expected one of active, deleted.',
		);
	});

	it('creates a group after checking the code is free', async () => {
		const { groups, requests } = client(xmlResponse(finderGroups), xmlResponse(finderNl2), xmlResponse(save));

		await expect(groups.create({ code: 'KEY-ACCOUNTS', name: 'Key accounts' })).rejects.toThrow(
			new DimensionGroupAlreadyExistsError('KEY-ACCOUNTS'),
		);

		const group = await groups.create({
			code: 'KEY-ACCOUNTS',
			name: 'Key accounts',
			shortName: 'Key',
			dimensions: [
				{ type: 'DEB', code: '1000' },
				{ type: 'DEB', code: '1001' },
				{ type: 'DEB', code: '1000' },
			],
		});

		expect(processXmlRequest(requests[2]?.body)).toBe(
			'<dimensiongroup status="active"><office>1000</office><code>KEY-ACCOUNTS</code><name>Key accounts</name>' +
				'<shortname>Key</shortname><dimensions>' +
				'<dimension><type>DEB</type><code>1000</code></dimension>' +
				'<dimension><type>DEB</type><code>1001</code></dimension>' +
				'</dimensions></dimensiongroup>',
		);
		expect(group).toMatchObject({ code: 'KEY-ACCOUNTS', shortName: 'Key', touched: 1 });
		expect(group.dimensions).toHaveLength(2);
	});

	it('saves a group without dimensions or short name', async () => {
		const { groups, requests } = client(xmlResponse(readEmpty));

		await groups.save({ code: 'NL-CUSTOMERS', name: 'Dutch customers & partners', shortName: null });

		expect(processXmlRequest(requests[0]?.body)).toContain('<shortname/><dimensions/></dimensiongroup>');
	});

	it('checks the input before any request', async () => {
		const { groups, requests } = client();

		await expect(groups.save({ code: 'nl', name: 'NL' })).rejects.toThrow(TypeError);
		await expect(groups.save({ code: 'NL', name: '' })).rejects.toThrow('Dimension group name must not be empty.');
		await expect(groups.save({ code: 'NL', name: 'x'.repeat(41) })).rejects.toThrow(/at most 40 characters/);
		await expect(groups.save({ code: 'NL', name: 'NL', shortName: 'x'.repeat(21) })).rejects.toThrow(
			/short name must be at most 20 characters/,
		);
		await expect(groups.create({ code: 'NL', name: 'NL', dimensions: [{ type: 'DEB', code: 'a b' }] })).rejects.toThrow(
			TypeError,
		);
		expect(requests).toHaveLength(0);
	});

	it('updates a group: adds and removes dimensions, keeps the rest', async () => {
		const { groups, requests } = client(xmlResponse(finderNl), xmlResponse(read), xmlResponse(read));

		await groups.update('NL-CUSTOMERS', {
			add: [
				{ type: 'DEB', code: '1003' },
				{ type: 'DEB', code: '1001' },
			],
			remove: [{ type: 'DEB', code: '1000' }],
		});

		expect(processXmlRequest(requests[2]?.body)).toBe(
			'<dimensiongroup status="active"><office>1000</office><code>NL-CUSTOMERS</code>' +
				'<name>Dutch customers &amp; partners</name><shortname>NL customers</shortname><dimensions>' +
				'<dimension><type>DEB</type><code>1001</code></dimension>' +
				'<dimension><type>KPL</type><code>100</code></dimension>' +
				'<dimension><type>DEB</type><code>1003</code></dimension>' +
				'</dimensions></dimensiongroup>',
		);
	});

	it('updates a group: replaces the dimensions and clears the short name', async () => {
		const { groups, requests } = client(xmlResponse(finderNl), xmlResponse(read), xmlResponse(read));

		await groups.update('NL-CUSTOMERS', { name: 'NL', shortName: null, dimensions: [{ type: 'KPL', code: '200' }] });

		expect(processXmlRequest(requests[2]?.body)).toContain(
			'<name>NL</name><shortname/><dimensions><dimension><type>KPL</type><code>200</code></dimension></dimensions>',
		);
	});

	it('does not update a group that does not exist', async () => {
		const { groups, requests } = client(xmlResponse(finderNl2));

		await expect(groups.update('NL-CUSTOMERS', { name: 'NL' })).rejects.toThrow(DimensionGroupNotFoundError);
		expect(requests).toHaveLength(1);
	});

	it('throws the ProcessXmlError when Twinfield refuses a save', async () => {
		const { groups } = client(xmlResponse(saveError));

		const error = await groups
			.save({ code: 'KEY-ACCOUNTS', name: 'Key accounts', dimensions: [{ type: 'DEB', code: '9999' }] })
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect(error).toHaveProperty('message', 'dimensiongroup/dimensions/dimension/code: Dimensie 9999 bestaat niet.');
	});

	it('deletes a group: empties it first', async () => {
		const { groups, requests } = client(xmlResponse(finderNl), xmlResponse(emptied), xmlResponse(deleted));

		await groups.delete('NL-CUSTOMERS');

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimensiongroup><office>1000</office><code>NL-CUSTOMERS</code><dimensions/></dimensiongroup>',
		);
		expect(processXmlRequest(requests[2]?.body)).toBe(
			'<dimensiongroup status="deleted"><office>1000</office><code>NL-CUSTOMERS</code></dimensiongroup>',
		);
	});

	it('refuses when emptying or deleting does not work', async () => {
		const { groups } = client(
			xmlResponse(finderNl),
			xmlResponse(read),
			xmlResponse(finderNl),
			xmlResponse(emptied),
			xmlResponse(deleteStillActive),
		);

		await expect(groups.delete('NL-CUSTOMERS')).rejects.toThrow(
			new UnexpectedResponseError('Dimension group NL-CUSTOMERS still has dimensions after emptying it.'),
		);
		await expect(groups.delete('NL-CUSTOMERS')).rejects.toThrow(
			new UnexpectedResponseError('Dimension group NL-CUSTOMERS is still active after deleting it.'),
		);
	});

	it('does not delete a group that does not exist', async () => {
		const { groups, requests } = client(xmlResponse(finderNl2));

		await expect(groups.delete('NL-CUSTOMERS')).rejects.toThrow(DimensionGroupNotFoundError);
		expect(requests).toHaveLength(1);
	});

	it('needs a company', async () => {
		const { fetch, requests } = mockFetch();
		const groups = new Twinfield({ tokens: staticTokens(), fetch }).dimensionGroups;

		await expect(groups.get('NL')).rejects.toThrow(
			new CompanyError("Dimension groups belong to a company: use company('1000') first."),
		);
		expect(requests).toHaveLength(0);
	});
});
