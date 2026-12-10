import activityActivate from '@solvebeam/twinfield-fixtures/soap/activity-activate.xml?raw';
import activityDelete from '@solvebeam/twinfield-fixtures/soap/activity-delete.xml?raw';
import activityRead from '@solvebeam/twinfield-fixtures/soap/activity-read.xml?raw';
import activityInherited from '@solvebeam/twinfield-fixtures/soap/activity-read-inherited.xml?raw';
import invalidChangeMode from '@solvebeam/twinfield-fixtures/soap/activity-read-invalid-change-mode.xml?raw';
import activityNotFound from '@solvebeam/twinfield-fixtures/soap/activity-read-not-found.xml?raw';
import activitySave from '@solvebeam/twinfield-fixtures/soap/activity-save.xml?raw';
import activitySaveError from '@solvebeam/twinfield-fixtures/soap/activity-save-error.xml?raw';
import finderActivities from '@solvebeam/twinfield-fixtures/soap/finder-activities.xml?raw';
import finderProjects from '@solvebeam/twinfield-fixtures/soap/finder-projects.xml?raw';
import projectRead from '@solvebeam/twinfield-fixtures/soap/project-read.xml?raw';
import projectInherited from '@solvebeam/twinfield-fixtures/soap/project-read-inherited.xml?raw';
import invalidCode from '@solvebeam/twinfield-fixtures/soap/project-read-invalid-code.xml?raw';
import projectNotFound from '@solvebeam/twinfield-fixtures/soap/project-read-not-found.xml?raw';
import projectSave from '@solvebeam/twinfield-fixtures/soap/project-save.xml?raw';
import { describe, expect, it } from 'vitest';
import { DimensionNotFoundError, ProcessXmlError, Twinfield, UnexpectedResponseError } from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch }).company('1000');

	return { projects: twinfield.projects, activities: twinfield.activities, requests };
}

const company = { organisation, code: '1000' };
const inherit = { code: null, change: 'inherit' };

/** The `<projects>` element every save sends when no setting is set: everything inherited. */
const inheritedProjects =
	'<projects><validfrom/><validtill/><invoicedescription/><authoriser locked="true" inherit="true"/>' +
	'<customer locked="true" inherit="true"/><billable locked="true" inherit="true" forratio="false"/>' +
	'<rate locked="true" inherit="true"/><quantities/></projects>';

describe('projects', () => {
	it('searches projects', async () => {
		const { projects, requests } = client(xmlResponse(finderProjects));

		const items = await projects.search().toArray();

		expect(requests[0]?.body).toContain('<string>dimtype</string><string>PRJ</string>');
		expect(items).toEqual([
			{ company, code: 'P0001', name: 'Website redesign' },
			{ company, code: 'P0002', name: 'Internal projects & overhead' },
		]);
	});

	it('reads a project with its time & expenses settings', async () => {
		const { projects } = client(xmlResponse(projectRead));

		expect(await projects.get('P0001')).toEqual({
			company,
			code: 'P0001',
			uid: '6d7bfbf1-58ce-4699-9a78-4fb50bc545be',
			name: 'Website redesign and API documentation for Example Holding',
			shortName: 'Website',
			status: 'active',
			inUse: true,
			behaviour: 'normal',
			touched: 3,
			modified: '2025-03-14T09:30:15',
			vatCode: 'VH',
			validFrom: '2025-01-01',
			validTill: '2025-12-31',
			invoiceDescription: 'Redesign of the website & the API documentation',
			authoriser: { code: 'SUPER', change: 'disallow' },
			customer: { code: '1010', change: 'allow' },
			billable: { billable: true, change: 'allow', forRatio: true },
			rate: { code: 'T001', change: 'disallow' },
			quantities: [
				{ label: 'KM', rate: 'KM', billable: false, billableLocked: true, mandatory: false },
				{ label: 'Parking', rate: null, billable: true, billableLocked: false, mandatory: true },
			],
		});
	});

	it('reads a hidden project with inherited settings', async () => {
		const { projects } = client(xmlResponse(projectInherited));

		expect(await projects.get('P0002')).toMatchObject({
			status: 'hidden',
			shortName: null,
			vatCode: null,
			validFrom: null,
			invoiceDescription: null,
			authoriser: inherit,
			customer: inherit,
			billable: { billable: null, change: 'inherit', forRatio: false },
			rate: inherit,
			quantities: [],
		});
	});

	it('throws DimensionNotFoundError for an unknown code or a code outside the format', async () => {
		const { projects } = client(xmlResponse(projectNotFound), xmlResponse(invalidCode));

		await expect(projects.get('P9999')).rejects.toThrow(DimensionNotFoundError);
		await expect(projects.get('NOPE')).rejects.toMatchObject({
			dimensionType: 'PRJ',
			dimensionCode: 'NOPE',
			reason: 'De code voldoet niet aan het formaat P[0-9][0-9][0-9][0-9].',
		});
	});

	it('creates a project; settings that are not set are inherited', async () => {
		const { projects, requests } = client(xmlResponse(projectNotFound), xmlResponse(projectSave));

		const project = await projects.create({
			code: 'P0100',
			name: 'Website redesign',
			shortName: 'Website',
			invoiceDescription: 'Website redesign',
			authoriser: { code: 'SUPER', change: 'disallow' },
			customer: '1010',
			billable: true,
			rate: { code: 'T001', change: 'disallow' },
			quantities: [{ label: 'KM', rate: 'KM', billableLocked: true }],
		});

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimension><office>1000</office><type>PRJ</type><code>P0100</code><name>Website redesign</name>' +
				'<shortname>Website</shortname><financials><vatcode/></financials><projects><validfrom/><validtill/>' +
				'<invoicedescription>Website redesign</invoicedescription>' +
				'<authoriser locked="true" inherit="false">SUPER</authoriser>' +
				'<customer locked="false" inherit="false">1010</customer>' +
				'<billable locked="false" inherit="false" forratio="false">true</billable>' +
				'<rate locked="true" inherit="false">T001</rate><quantities><quantity><label>KM</label><rate>KM</rate>' +
				'<billable locked="true">false</billable><mandatory>false</mandatory></quantity></quantities>' +
				'</projects></dimension>',
		);
		expect(project).toMatchObject({ code: 'P0100', vatCode: null, modified: null, validFrom: null });
	});

	it('updates a project, keeping the settings that are left out', async () => {
		const { projects, requests } = client(xmlResponse(projectRead), xmlResponse(projectSave));

		await projects.update('P0001', { validTill: '2026-12-31', customer: null, shortName: null, quantities: [] });

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimension><office>1000</office><type>PRJ</type><code>P0001</code>' +
				'<name>Website redesign and API documentation for Example Holding</name><shortname/>' +
				'<financials><vatcode>VH</vatcode></financials><projects><validfrom>20250101</validfrom>' +
				'<validtill>20261231</validtill>' +
				'<invoicedescription>Redesign of the website &amp; the API documentation</invoicedescription>' +
				'<authoriser locked="true" inherit="false">SUPER</authoriser>' +
				'<customer locked="true" inherit="true"/>' +
				'<billable locked="false" inherit="false" forratio="true">true</billable>' +
				'<rate locked="true" inherit="false">T001</rate><quantities/></projects></dimension>',
		);
	});

	it('checks the input before any request', async () => {
		const { projects, requests } = client();

		await expect(projects.save({ code: 'P0100', name: 'x'.repeat(81) })).rejects.toThrow(
			/Project name must be at most 80 characters/,
		);
		await expect(projects.save({ code: 'P0100', name: 'Website', validFrom: '2026-02-30' })).rejects.toThrow(
			'Valid from must be a date yyyy-mm-dd, "2026-02-30" given.',
		);
		await expect(projects.save({ code: 'P0100', name: 'Website', customer: 'acme' })).rejects.toThrow(TypeError);
		await expect(projects.save({ code: 'P0100', name: 'Website', vatCode: 'vh' })).rejects.toThrow(TypeError);
		await expect(
			projects.save({ code: 'P0100', name: 'Website', invoiceDescription: 'x'.repeat(129) }),
		).rejects.toThrow(/Invoice description must be at most 128 characters/);
		await expect(projects.save({ code: 'P0100', name: 'Website', quantities: [{ label: '' }] })).rejects.toThrow(
			'Quantity label must not be empty.',
		);
		await expect(
			projects.save({ code: 'P0100', name: 'Website', quantities: [{ label: 'KM', rate: 'km' }] }),
		).rejects.toThrow(TypeError);
		expect(requests).toHaveLength(0);
	});
});

describe('activities', () => {
	it('searches activities', async () => {
		const { activities, requests } = client(xmlResponse(finderActivities));

		const page = await activities.search('A*').get();

		expect(requests[0]?.body).toContain('<string>dimtype</string><string>ACT</string>');
		expect(page.items[1]).toEqual({ company, code: 'A002', name: 'Consultancy & advice' });
	});

	it('reads an activity', async () => {
		const { activities } = client(xmlResponse(activityRead), xmlResponse(activityInherited));

		expect(await activities.get('A001')).toMatchObject({
			code: 'A001',
			name: 'Deploy API documentation',
			shortName: 'API docs',
			vatCode: 'VH',
			customer: { code: '1010', change: 'allow' },
		});
		expect(await activities.get('A002')).toMatchObject({ status: 'hidden', customer: inherit });
	});

	it('refuses inherit="true" with locked="false"', async () => {
		const { activities } = client(xmlResponse(invalidChangeMode));

		await expect(activities.get('A001')).rejects.toThrow(
			new UnexpectedResponseError(
				'dimension/projects/customer is "1010", expected a valid change mode, not inherit="true" with locked="false".',
			),
		);
	});

	it('creates an activity with every setting inherited', async () => {
		const { activities, requests } = client(xmlResponse(activityNotFound), xmlResponse(activitySave));

		await activities.create({ code: 'A100', name: 'Deploy API documentation' });

		expect(processXmlRequest(requests[1]?.body)).toBe(
			'<dimension><office>1000</office><type>ACT</type><code>A100</code><name>Deploy API documentation</name>' +
				`<shortname/><financials><vatcode/></financials>${inheritedProjects}</dimension>`,
		);
	});

	it('sends a billable setting with its change mode and ratio', async () => {
		const { activities, requests } = client(xmlResponse(activitySave));

		await activities.save({
			code: 'A100',
			name: 'Deploy API documentation',
			billable: { billable: false, change: 'disallow', forRatio: true },
			authoriser: { change: 'inherit' },
		});

		const request = processXmlRequest(requests[0]?.body);

		expect(request).toContain('<authoriser locked="true" inherit="true"/>');
		expect(request).toContain('<billable locked="true" inherit="false" forratio="true">false</billable>');
	});

	it('limits the name of an activity to 40 characters', async () => {
		const { activities } = client();

		await expect(activities.save({ code: 'A100', name: 'x'.repeat(41) })).rejects.toThrow(
			/Activity name must be at most 40 characters, 41 given/,
		);
	});

	it('throws the ProcessXmlError when Twinfield refuses the VAT code', async () => {
		const { activities } = client(xmlResponse(activitySaveError));

		await expect(activities.save({ code: 'A100', name: 'Deploy', vatCode: 'XX' })).rejects.toThrow(ProcessXmlError);
	});

	it('deletes and activates an activity', async () => {
		const { activities } = client(xmlResponse(activityDelete), xmlResponse(activityActivate));

		await expect(activities.delete('A001')).resolves.toBe('deleted');
		await expect(activities.activate('A001')).resolves.toBeUndefined();
	});
});
