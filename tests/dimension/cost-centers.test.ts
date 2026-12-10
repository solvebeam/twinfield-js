import activate from '@solvebeam/twinfield-fixtures/soap/cost-center-activate.xml?raw';
import deleted from '@solvebeam/twinfield-fixtures/soap/cost-center-delete.xml?raw';
import deleteHidden from '@solvebeam/twinfield-fixtures/soap/cost-center-delete-hidden.xml?raw';
import read from '@solvebeam/twinfield-fixtures/soap/cost-center-read.xml?raw';
import readHidden from '@solvebeam/twinfield-fixtures/soap/cost-center-read-hidden.xml?raw';
import notFound from '@solvebeam/twinfield-fixtures/soap/cost-center-read-not-found.xml?raw';
import unknownBehaviour from '@solvebeam/twinfield-fixtures/soap/cost-center-read-unknown-behaviour.xml?raw';
import wrongType from '@solvebeam/twinfield-fixtures/soap/cost-center-read-wrong-type.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/cost-center-save.xml?raw';
import saveError from '@solvebeam/twinfield-fixtures/soap/cost-center-save-error.xml?raw';
import finderCostCenters from '@solvebeam/twinfield-fixtures/soap/finder-cost-centers.xml?raw';
import { describe, expect, it } from 'vitest';
import {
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

	return { twinfield, costCenters: twinfield.company('1000').costCenters, requests };
}

const company = { organisation, code: '1000' };

describe('costCenters', () => {
	it('searches cost centers with the Finder', async () => {
		const { costCenters, requests } = client(xmlResponse(finderCostCenters));

		const page = await costCenters.search('1*').get();

		expect(requests[0]?.body).toContain('<type>DIM</type>');
		expect(requests[0]?.body).toContain('<string>dimtype</string><string>KPL</string>');
		expect(page.items).toEqual([
			{ company, code: '100', name: 'Sales & marketing' },
			{ company, code: '200', name: 'Research' },
		]);
	});

	it('reads a cost center', async () => {
		const { costCenters, requests } = client(xmlResponse(read));

		const costCenter = await costCenters.get('100');

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<read><type>dimensions</type><office>1000</office><dimtype>KPL</dimtype><code>100</code></read>',
		);
		expect(costCenter).toEqual({
			company,
			code: '100',
			uid: '5f3c2a1e-7b4d-4e8f-9a6b-1c2d3e4f5a6b',
			name: 'Sales & marketing',
			status: 'active',
			inUse: true,
			behaviour: 'normal',
			touched: 2,
			modified: '2025-03-14T09:30:15',
		});
	});

	it('reads a hidden cost center', async () => {
		const { costCenters } = client(xmlResponse(readHidden));

		expect((await costCenters.get('100')).status).toBe('hidden');
	});

	it('throws DimensionNotFoundError for an unknown code, and find() gives undefined', async () => {
		const { costCenters } = client(xmlResponse(notFound), xmlResponse(notFound));

		const error = await costCenters.get('999').catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(DimensionNotFoundError);
		expect(error).toMatchObject({ dimensionType: 'KPL', dimensionCode: '999' });
		expect(error).toHaveProperty('cause.name', 'ProcessXmlError');
		await expect(costCenters.find('999')).resolves.toBeUndefined();
	});

	it('refuses a response of another type or with an unknown behaviour', async () => {
		const { costCenters } = client(xmlResponse(wrongType), xmlResponse(unknownBehaviour));

		await expect(costCenters.get('100')).rejects.toThrow(
			new UnexpectedResponseError('dimension/type is "ACT", expected KPL.'),
		);
		await expect(costCenters.get('100')).rejects.toThrow(/dimension\/behaviour is ".*", expected one of normal/);
	});

	it('creates a cost center after checking the code is free', async () => {
		const { costCenters, requests } = client(xmlResponse(notFound), xmlResponse(save));

		const costCenter = await costCenters.create({ code: '200', name: 'Marketing' });

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimension><office>1000</office><type>KPL</type><code>200</code><name>Marketing</name></dimension>',
		);
		expect(costCenter).toMatchObject({ code: '200', name: 'Marketing', touched: 0, modified: null });
	});

	it('does not overwrite an existing cost center', async () => {
		const { costCenters, requests } = client(xmlResponse(read));

		await expect(costCenters.create({ code: '100', name: 'Sales' })).rejects.toThrow(
			new DimensionAlreadyExistsError('KPL', '100'),
		);
		expect(requests).toHaveLength(1);
	});

	it('checks the input before any request', async () => {
		const { costCenters, requests } = client();

		await expect(costCenters.create({ code: 'sales', name: 'Sales' })).rejects.toThrow(TypeError);
		await expect(costCenters.create({ code: '300', name: '' })).rejects.toThrow('Cost center name must not be empty.');
		await expect(costCenters.save({ code: '300', name: 'x'.repeat(81) })).rejects.toThrow(
			/Cost center name must be at most 80 characters, 81 given/,
		);
		expect(requests).toHaveLength(0);
	});

	it('updates a cost center, keeping what is left out', async () => {
		const { costCenters, requests } = client(
			xmlResponse(read),
			xmlResponse(save),
			xmlResponse(read),
			xmlResponse(save),
		);

		await costCenters.update('100', { name: 'Research' });
		await costCenters.update('100', {});

		expect(processXmlRequest(requests[1]?.body)).toContain('<code>100</code><name>Research</name>');
		expect(processXmlRequest(requests[3]?.body)).toContain('<code>100</code><name>Sales &amp; marketing</name>');
	});

	it('throws the ProcessXmlError when Twinfield refuses a save', async () => {
		const { costCenters } = client(xmlResponse(saveError));

		const error = await costCenters.save({ code: 'SALES', name: 'Sales' }).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect(error).toHaveProperty('message', 'dimension/code: Code voldoet niet aan het formaat [0-9][0-9][0-9].');
	});

	it('deletes, hides and activates a cost center', async () => {
		const { costCenters, requests } = client(xmlResponse(deleted), xmlResponse(deleteHidden), xmlResponse(activate));

		await expect(costCenters.delete('200')).resolves.toBe('deleted');
		await expect(costCenters.delete('100')).resolves.toBe('hidden');
		await expect(costCenters.activate('100')).resolves.toBeUndefined();

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<dimension status="deleted"><office>1000</office><type>KPL</type><code>200</code></dimension>',
		);
		expect(processXmlRequest(requests[2]?.body)).toBe(
			'<dimension status="active"><office>1000</office><type>KPL</type><code>100</code></dimension>',
		);
	});

	it('refuses a delete that leaves the cost center active', async () => {
		const { costCenters } = client(xmlResponse(activate));

		await expect(costCenters.delete('100')).rejects.toThrow('Cost center 100 is still active after deleting it.');
	});

	it('needs a company', async () => {
		const { twinfield, requests } = client();

		await expect(twinfield.costCenters.get('100')).rejects.toThrow(
			new CompanyError("Cost centers belong to a company: use company('1000') first."),
		);
		await expect(twinfield.costCenters.delete('100')).rejects.toThrow(CompanyError);
		expect(requests).toHaveLength(0);
	});
});
