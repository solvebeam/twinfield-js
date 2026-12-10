import journalPost from '@solvebeam/twinfield-fixtures/soap/journal-transaction-post.xml?raw';
import save from '@solvebeam/twinfield-fixtures/soap/time-entry-save.xml?raw';
import saveFailed from '@solvebeam/twinfield-fixtures/soap/time-entry-save-failed.xml?raw';
import saveIndirect from '@solvebeam/twinfield-fixtures/soap/time-entry-save-indirect.xml?raw';
import saveMany from '@solvebeam/twinfield-fixtures/soap/time-entry-save-many.xml?raw';
import unknownLine from '@solvebeam/twinfield-fixtures/soap/time-entry-save-unknown-line.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	ProcessXmlError,
	type TimeEntryInput,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { timeEntries: twinfield.company('1000').timeEntries, requests, twinfield };
}

/** XML as it is escaped in the SOAP response. */
function escaped(xml: string): string {
	return xml.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** The fixture with one value of the first line replaced. */
function withLine(from: string, to: string): string {
	return save.replace(escaped(from), escaped(to));
}

const MONDAY: TimeEntryInput = {
	type: 'direct',
	user: 'JDOE',
	date: '2026-11-10',
	project: 'P0099',
	activity: 'A010',
	lines: [{ type: 'time', duration: 240 }],
};

async function refusal(input: TimeEntryInput): Promise<Error> {
	const { timeEntries, requests } = client();

	try {
		await timeEntries.save(input);
	} catch (error) {
		expect(requests).toHaveLength(0);

		return error as Error;
	}

	throw new Error('Expected the input to be refused.');
}

describe('timeEntries.save', () => {
	it('saves a time entry and reads what Twinfield added', async () => {
		const { timeEntries, requests } = client(xmlResponse(save));

		const entry = await timeEntries.save({
			...MONDAY,
			lines: [
				{ type: 'time', duration: 240, description: 'Deploy' },
				{ type: 'quantity', quantity: '1.5' },
			],
		});

		// The request example of the Twinfield documentation, with our company, user and date.
		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<teqs><teq><header><office>1000</office><code>DIRECT</code><user>JDOE</user><date>20261110</date>' +
				'<prj1>P0099</prj1><prj2>A010</prj2></header><lines>' +
				'<line type="TIME"><duration>240</duration><description>Deploy</description></line>' +
				'<line type="QUANTITY"><value1>1.5</value1></line>' +
				'</lines></teq></teqs>',
		);
		expect(entry).toEqual({
			company: { organisation, code: '1000' },
			type: 'direct',
			user: { code: 'JDOE', name: 'John Doe', shortName: 'John' },
			date: '2026-11-10',
			project: { code: 'P0099', name: 'API documentation', shortName: 'API documentation' },
			activity: { code: 'A010', name: 'Deploy API documentation', shortName: 'API documentation' },
			customer: '1010',
			authoriser: { code: 'SUPER', name: 'Site supervisor', shortName: 'Site supervisor' },
			timeLines: [
				{
					id: 1,
					duration: 240,
					internalValue: '240.00',
					externalValue: '400.00',
					description: 'Deploy',
					billable: true,
					rate: {
						code: 'T001',
						name: 'Normal rate',
						shortName: 'Normal rate',
						internalPrice: '15.0000',
						externalPrice: '25.0000',
						units: '15.00',
					},
					currency: 'EUR',
				},
			],
			quantityLines: [
				{
					id: 2,
					quantity: '1.5',
					internalValue: '15.00',
					externalValue: '30.00',
					billable: false,
					rate: {
						code: 'KM',
						name: 'KM',
						shortName: 'KM',
						internalPrice: '10.0000',
						externalPrice: '20.0000',
						units: '1',
					},
					currency: 'EUR',
				},
			],
		});
	});

	it('writes every field of a line', async () => {
		const { timeEntries, requests } = client(xmlResponse(save));

		await timeEntries.save({
			...MONDAY,
			lines: [
				{ type: 'time', duration: 60, description: 'Review', billable: false, rate: 'T001' },
				{ type: 'quantity', quantity: '12', rate: 'KM', billable: true },
			],
		});

		const request = processXmlRequest(requests[0]?.body);

		expect(request).toContain(
			'<line type="TIME"><duration>60</duration><description>Review</description><billable>0</billable>' +
				'<ratecode>T001</ratecode></line>',
		);
		expect(request).toContain(
			'<line type="QUANTITY"><value1>12</value1><ratecode1>KM</ratecode1><billable1>1</billable1></line>',
		);
	});

	it('leaves out an empty description and a billable time line', async () => {
		const { timeEntries, requests } = client(xmlResponse(save));

		await timeEntries.save({ ...MONDAY, lines: [{ type: 'time', duration: 60, description: '', billable: true }] });

		expect(processXmlRequest(requests[0]?.body)).toContain(
			'<line type="TIME"><duration>60</duration><billable>1</billable></line>',
		);
	});

	it('sends a quantity that is not billable and reads a user without name', async () => {
		const { timeEntries, requests } = client(
			xmlResponse(withLine('<user name="John Doe" shortname="John">JDOE</user>', '<user>JDOE</user>')),
		);

		const entry = await timeEntries.save({ ...MONDAY, lines: [{ type: 'quantity', quantity: '3', billable: false }] });

		expect(processXmlRequest(requests[0]?.body)).toContain(
			'<line type="QUANTITY"><value1>3</value1><billable1>0</billable1></line>',
		);
		expect(entry.user).toEqual({ code: 'JDOE', name: null, shortName: null });
	});

	it('reads a negative quantity, as twinfield-php does', async () => {
		const { timeEntries } = client(
			xmlResponse(
				save.replace(
					'value1 internal="15.00" external="30.00"&gt;1.5&lt;',
					'value1 internal="15.00" external="30.00"&gt;-1.5&lt;',
				),
			),
		);

		const entry = await timeEntries.save(MONDAY);

		expect(entry.quantityLines[0]?.quantity).toBe('-1.5');
	});

	it('saves an entry without project', async () => {
		const { timeEntries, requests } = client(xmlResponse(saveIndirect));

		const entry = await timeEntries.save({
			type: 'indirect',
			user: 'JDOE',
			date: '2026-11-10',
			lines: [{ type: 'time', duration: 60 }],
		});

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<teqs><teq><header><office>1000</office><code>INDIRECT</code><user>JDOE</user><date>20261110</date>' +
				'</header><lines><line type="TIME"><duration>60</duration></line></lines></teq></teqs>',
		);
		expect(entry.type).toBe('indirect');
		expect(entry.project).toBeNull();
		expect(entry.activity).toBeNull();
		expect(entry.customer).toBeNull();
		expect(entry.authoriser).toBeNull();
		expect(entry.timeLines[0]?.description).toBeNull();
		expect(entry.timeLines[0]?.rate.externalPrice).toBe('0.0000');
		expect(entry.quantityLines).toEqual([]);
	});

	it('sends personal time', async () => {
		const { timeEntries, requests } = client(
			xmlResponse(saveIndirect.replace(escaped('<code>INDIRECT</code>'), escaped('<code>PERSONAL</code>'))),
		);

		const entry = await timeEntries.save({
			type: 'personal',
			user: 'JDOE',
			date: '2026-11-10',
			lines: [{ type: 'time', duration: 480, description: 'Leave' }],
		});

		expect(processXmlRequest(requests[0]?.body)).toContain('<code>PERSONAL</code>');
		expect(entry.type).toBe('personal');
	});

	it('throws when Twinfield refuses the entry', async () => {
		const { timeEntries } = client(xmlResponse(saveFailed));

		const error = await timeEntries.save({ ...MONDAY, user: 'NOBODY' }).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as ProcessXmlError).message).toBe('teqs/teq/header/user: De gebruiker NOBODY bestaat niet.');
	});

	it('throws on another root element', async () => {
		const { timeEntries } = client(xmlResponse(journalPost));

		await expect(timeEntries.save(MONDAY)).rejects.toThrow(
			new UnexpectedResponseError('Expected a <teqs> response, got <transaction>.'),
		);
	});

	it('throws on an unknown line type', async () => {
		const { timeEntries } = client(xmlResponse(unknownLine));

		await expect(timeEntries.save(MONDAY)).rejects.toThrow(
			new UnexpectedResponseError('teqs/teq/lines/line[2]/@type is "EXPENSE", expected TIME or QUANTITY.'),
		);
	});

	it.each([
		[
			'an unknown type',
			'<code>DIRECT</code>',
			'<code>OTHER</code>',
			'teqs/teq/header/code is "OTHER", expected DIRECT, INDIRECT or PERSONAL.',
		],
		['an empty date', '<date>20261110</date>', '<date></date>', 'teqs/teq/header/date is empty.'],
		[
			'an empty user',
			'<user name="John Doe" shortname="John">JDOE</user>',
			'<user/>',
			'teqs/teq/header/user is "", expected a code.',
		],
		[
			'an invalid flag',
			'<billable>1</billable>',
			'<billable>yes</billable>',
			'teqs/teq/lines/line[1]/billable is "yes", expected 1 or 0.',
		],
		[
			'an invalid amount',
			'<duration internal="240.00" external="400.00">',
			'<duration internal="240.00" external="4,00">',
			'teqs/teq/lines/line[1]/duration/@external is "4,00", expected an amount.',
		],
		[
			'an invalid price',
			'<ratecode internal="15.00"',
			'<ratecode internal="-15"',
			'teqs/teq/lines/line[1]/ratecode/@internal is "-15", expected a price.',
		],
		[
			'invalid units',
			'units="15.00"',
			'units="many"',
			'teqs/teq/lines/line[1]/ratecode/@units is "many", expected a number.',
		],
		[
			'an empty rate',
			'<ratecode1 internal="10.00" external="20.00" units="1" name="KM" shortname="KM">KM</ratecode1>',
			'<ratecode1/>',
			'teqs/teq/lines/line[2]/ratecode1 is "", expected a rate code.',
		],
		[
			'an invalid quantity',
			'>1.5</value1>',
			'>1,5</value1>',
			'teqs/teq/lines/line[2]/value1 is "1,5", expected a quantity.',
		],
	])('throws on %s in the response', async (_, from, to, message) => {
		const { timeEntries } = client(xmlResponse(withLine(from, to)));

		await expect(timeEntries.save(MONDAY)).rejects.toThrow(new UnexpectedResponseError(message));
	});

	it.each<[string, TimeEntryInput, string]>([
		['without lines', { ...MONDAY, lines: [] }, 'A time entry needs at least one time or quantity line.'],
		['without project', { ...MONDAY, project: undefined as never }, 'needs a project and an activity'],
		['an empty user', { ...MONDAY, user: '' }, 'is not a code'],
		['a lowercase user', { ...MONDAY, user: 'jdoe' }, 'is not a code'],
		['an empty project', { ...MONDAY, project: '' }, 'is not a code'],
		['an empty activity', { ...MONDAY, activity: '' }, 'is not a code'],
		['an invalid date', { ...MONDAY, date: '2026-02-30' }, 'Time entry date must be a date yyyy-mm-dd'],
		['an unknown type', { ...MONDAY, type: 'other' as never }, 'must be direct, indirect or personal'],
		['duration zero', { ...MONDAY, lines: [{ type: 'time', duration: 0 }] }, 'Duration must be a whole number'],
		[
			'a fractional duration',
			{ ...MONDAY, lines: [{ type: 'time', duration: 1.5 }] },
			'Duration must be a whole number',
		],
		[
			'a rate that is not a code',
			{ ...MONDAY, lines: [{ type: 'time', duration: 60, rate: 'T 001' }] },
			'is not a code',
		],
		['a quantity with a comma', { ...MONDAY, lines: [{ type: 'quantity', quantity: '1,5' }] }, 'is not a quantity'],
		['a negative quantity', { ...MONDAY, lines: [{ type: 'quantity', quantity: '-1' }] }, 'is not a quantity'],
		[
			'a quantity that is not a number',
			{ ...MONDAY, lines: [{ type: 'quantity', quantity: '1e3' }] },
			'is not a quantity',
		],
		[
			'an unknown line type',
			{ ...MONDAY, lines: [{ type: 'expense' } as never] },
			'Line type must be time or quantity',
		],
	])('refuses an entry with %s before sending', async (_, input, message) => {
		const error = await refusal(input);

		expect(error.message).toContain(message);
	});

	it('needs a company', async () => {
		const { fetch } = mockFetch();
		const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

		await expect(twinfield.timeEntries.save(MONDAY)).rejects.toBeInstanceOf(CompanyError);
	});
});

describe('timeEntries.saveMany', () => {
	const TUESDAY: TimeEntryInput = {
		...MONDAY,
		user: 'NOBODY',
		date: '2026-11-11',
		lines: [{ type: 'time', duration: 60 }],
	};

	it('gives a result per entry', async () => {
		const { timeEntries, requests } = client(xmlResponse(saveMany));

		const result = await timeEntries.saveMany([MONDAY, TUESDAY]);

		expect(processXmlRequest(requests[0]?.body).match(/<teq>/g)).toHaveLength(2);
		expect(result.results).toHaveLength(2);
		expect(result.allSaved).toBe(false);
		expect(result.saved).toHaveLength(1);
		expect(result.failed).toHaveLength(1);

		const [monday, tuesday] = result.results;

		expect(monday?.saved).toBe(true);
		expect(monday?.index).toBe(0);
		expect(monday?.input).toBe(MONDAY);
		expect(monday?.saved && monday.timeEntry.user.code).toBe('JDOE');
		expect(monday?.warnings).toEqual([]);
		expect(tuesday?.saved).toBe(false);
		expect(tuesday?.index).toBe(1);
		expect(tuesday?.input).toBe(TUESDAY);
		expect(tuesday?.saved === false && tuesday.message).toBe(
			'teqs/teq[2]/header/user: De gebruiker NOBODY bestaat niet.',
		);
		expect(tuesday?.saved === false && tuesday.errors).toHaveLength(1);
	});

	it('gives an empty result for no entries, without a request', async () => {
		const { timeEntries, requests } = client();

		expect(await timeEntries.saveMany([])).toEqual({ results: [], saved: [], failed: [], allSaved: true });
		expect(requests).toHaveLength(0);
	});

	it('validates every entry before sending', async () => {
		const { timeEntries, requests } = client();

		await expect(timeEntries.saveMany([MONDAY, { ...TUESDAY, lines: [] }])).rejects.toBeInstanceOf(RangeError);
		expect(requests).toHaveLength(0);
	});

	it('throws when another number of entries comes back', async () => {
		const { timeEntries } = client(xmlResponse(saveMany));

		await expect(timeEntries.saveMany([MONDAY])).rejects.toThrow(
			new UnexpectedResponseError('Sent 1 time entries, got 2 back.'),
		);
	});

	it('throws on another result', async () => {
		const { timeEntries } = client(
			xmlResponse(saveMany.replace(escaped('<teq result="0">'), escaped('<teq result="2">'))),
		);

		await expect(timeEntries.saveMany([MONDAY, TUESDAY])).rejects.toThrow(
			new UnexpectedResponseError('teqs/teq[2]/@result is "2", expected 1 or 0.'),
		);
	});

	it('passes on other errors', async () => {
		const { fetch } = mockFetch(new Response('Server error', { status: 500 }));
		const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

		await expect(twinfield.company('1000').timeEntries.saveMany([MONDAY])).rejects.not.toBeInstanceOf(ProcessXmlError);
	});
});
