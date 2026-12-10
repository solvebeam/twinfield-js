import definition030 from '@solvebeam/twinfield-fixtures/soap/browse-definition-030_3.xml?raw';
import definitionUnknown from '@solvebeam/twinfield-fixtures/soap/browse-definition-unknown.xml?raw';
import empty from '@solvebeam/twinfield-fixtures/soap/browse-empty.xml?raw';
import browseFields from '@solvebeam/twinfield-fixtures/soap/browse-fields.xml?raw';
import incomplete from '@solvebeam/twinfield-fixtures/soap/browse-incomplete.xml?raw';
import otherCompany from '@solvebeam/twinfield-fixtures/soap/browse-other-company.xml?raw';
import totals from '@solvebeam/twinfield-fixtures/soap/browse-totals.xml?raw';
import transactionLines from '@solvebeam/twinfield-fixtures/soap/browse-transaction-lines.xml?raw';
import unknownField from '@solvebeam/twinfield-fixtures/soap/browse-unknown-field.xml?raw';
import unknownType from '@solvebeam/twinfield-fixtures/soap/browse-unknown-type.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	BrowseCode,
	type BrowseRow,
	browseCodeLabel,
	CompanyError,
	isDraftLine,
	ProcessXmlError,
	periodOf,
	sameTransactionLine,
	Twinfield,
	transactionOfLine,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

const COLUMNS = [
	'fin.trs.head.code',
	'fin.trs.head.number',
	'fin.trs.head.date',
	'fin.trs.head.yearperiod',
	'fin.trs.line.valuesigned',
	'fin.trs.head.modified',
	'fin.trs.head.status',
	'fin.trs.line.description',
	'fin.trs.line.quantity',
	'fin.trs.head.year',
];

const company = { organisation, code: '1000' };

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { twinfield: twinfield.company('1000'), requests, withoutCompany: twinfield };
}

/** A ProcessXml response in a SOAP envelope, as Twinfield sends it. */
function processXmlResponse(xml: string): Response {
	const escaped = xml.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

	return xmlResponse(
		'<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
			'<soap:Body><ProcessXmlStringResponse xmlns="http://www.twinfield.com/"><ProcessXmlStringResult>' +
			escaped +
			'</ProcessXmlStringResult></ProcessXmlStringResponse></soap:Body></soap:Envelope>',
	);
}

/** Every value of the row, read with the reader for the type of its column. */
function readAll(row: BrowseRow, columns: readonly { field: string; type: string }[]): unknown[] {
	return columns.map(({ field, type }) => {
		const value = row.values()[field];

		switch (type) {
			case 'Value':
				return row.amount(field);
			case 'Date':
				return row.nullableDate(field);
			case 'Datetime':
				return value === '' ? null : row.dateTime(field);
			case 'Number':
			case 'Decimal':
				return row.nullableDecimal(field);
			default:
				return row.nullableString(field);
		}
	});
}

describe('browse', () => {
	it('builds the request', () => {
		const { twinfield } = client();
		const query = twinfield
			.browse(BrowseCode.GeneralLedgerDetailsV3)
			.columns('fin.trs.head.code', 'fin.trs.head.status')
			.between('fin.trs.head.yearperiod', periodOf(2026, 0), '2026/55')
			.equal('fin.trs.head.status', 'normal')
			.notBetween('fin.trs.line.dim1', 1000, 1999)
			.like('fin.trs.line.dim2', '13*')
			.sortBy('fin.trs.head.code')
			.sortBy('fin.trs.head.number', 'descending');

		expect(query.code).toBe('030_3');
		expect(query.toXml()).toBe(
			'<columns code="030_3" optimize="true">' +
				'<sort><field order="ascending">fin.trs.head.code</field>' +
				'<field order="descending">fin.trs.head.number</field></sort>' +
				'<column><field>fin.trs.head.code</field><visible>true</visible></column>' +
				'<column><field>fin.trs.head.status</field><visible>true</visible>' +
				'<operator>equal</operator><from>normal</from></column>' +
				'<column><field>fin.trs.head.yearperiod</field>' +
				'<operator>between</operator><from>2026/00</from><to>2026/55</to></column>' +
				'<column><field>fin.trs.line.dim1</field>' +
				'<operator>notbetween</operator><from>1000</from><to>1999</to></column>' +
				'<column><field>fin.trs.line.dim2</field><operator>like</operator><from>13*</from></column>' +
				'</columns>',
		);
	});

	it('escapes values', () => {
		const query = client()
			.twinfield.browse('030_3')
			.columns('fin.trs.head.code')
			.equal('fin.trs.line.description', 'A&B <c>');

		expect(query.toXml()).toContain('<from>A&amp;B &lt;c&gt;</from>');
	});

	it('formats dates, and moments in UTC', () => {
		const xml = client()
			.twinfield.browse('030_3')
			.columns('fin.trs.head.code')
			.betweenDates('fin.trs.head.date', '2026-01-01', '2026-01-31')
			.betweenDateTimes('fin.trs.head.modified', '2026-04-28T00:30:00+02:00', new Date('2026-04-28T22:30:00Z'))
			.equal('fin.trs.head.regime', 'Fiscal')
			.toXml();

		expect(xml).toContain('<from>20260101</from><to>20260131</to>');
		expect(xml).toContain('<from>20260427223000</from><to>20260428223000</to>');
		expect(xml).toContain('<from>Fiscal</from>');
	});

	it('is immutable and replaces criteria', () => {
		const base = client().twinfield.browse('030_3').columns('fin.trs.head.code');
		const first = base.equal('fin.trs.head.status', 'normal');
		const second = first.equal('fin.trs.head.status', 'final');

		expect(base.toXml()).not.toContain('fin.trs.head.status');
		expect(first.toXml()).toContain('<from>normal</from>');
		expect(second.toXml()).toContain('<from>final</from>');
		expect(second.toXml()).not.toContain('normal');
	});

	it('moves a field that is sorted on again to the end, and sorts on at most 3 fields', () => {
		const query = client()
			.twinfield.browse('000')
			.columns('fin.trs.head.code')
			.sortBy('fin.trs.head.code')
			.sortBy('fin.trs.head.number')
			.sortBy('fin.trs.head.code', 'descending');

		expect(query.toXml()).toContain(
			'<sort><field order="ascending">fin.trs.head.number</field>' +
				'<field order="descending">fin.trs.head.code</field></sort>',
		);
		expect(() => query.sortBy('fin.trs.line.dim1').sortBy('fin.trs.line.dim2')).toThrow(
			new RangeError('Twinfield sorts browse data on at most 3 fields.'),
		);
	});

	it('refuses invalid input', () => {
		const { twinfield, withoutCompany } = client();
		const query = twinfield.browse('030_3');

		expect(() => query.columns('')).toThrow(TypeError);
		expect(() => query.columns('code')).toThrow('"code" is not a browse field, e.g. fin.trs.head.code.');
		expect(() => query.columns('fin.trs.head.code', 'fin.trs.head.code')).toThrow('asked for once');
		expect(() => query.equal('fin.trs.head.code', '')).toThrow('Value value of a browse criterion must not be empty.');
		expect(() => query.between('fin.trs.head.number', '1', '')).toThrow('To value');
		expect(() => query.equal('fin.trs.line.description', 'x'.repeat(41))).toThrow('at most 40 characters');
		expect(() => query.equal('fin.trs.head.number', Number.NaN)).toThrow('finite number');
		expect(() => query.equal('fin.trs.head.office', '1001')).toThrow('use company() for another company');
		expect(() => query.between('fin.trs.head.office', '1000', '1000')).toThrow(TypeError);
		expect(() => withoutCompany.browse('030_3').equal('fin.trs.head.office', '1000')).toThrow('(none)');
		expect(() => twinfield.browse('')).toThrow(new TypeError('Browse code must not be empty.'));
		expect(() => query.betweenDates('fin.trs.head.date', '2026-02-30', '2026-03-01')).toThrow(TypeError);
		expect(() => query.betweenDateTimes('fin.trs.head.modified', '2026-04-28T00:30:00', new Date())).toThrow(
			'with a time zone',
		);
		expect(() => query.betweenDateTimes('fin.trs.head.modified', '2026-02-30T00:00:00Z', new Date())).toThrow(
			TypeError,
		);
		expect(() => query.betweenDateTimes('fin.trs.head.modified', new Date(Number.NaN), new Date())).toThrow(
			'From is not a valid moment.',
		);
		expect(query.equal('fin.trs.head.office', '1000').toXml()).toContain('<from>1000</from>');
	});

	it('needs columns and a company', async () => {
		const { twinfield, withoutCompany } = client();

		await expect(twinfield.browse('030_3').get()).rejects.toThrow('at least one column');
		await expect(withoutCompany.browse('030_3').columns('fin.trs.head.code').get()).rejects.toThrow(CompanyError);
	});

	it('reads transaction lines', async () => {
		const { twinfield, requests } = client(xmlResponse(transactionLines));
		const query = twinfield
			.browse('030_3')
			.columns(...COLUMNS)
			.between('fin.trs.head.yearperiod', '2026/00', '2026/55');
		const result = await query.get();

		expect(processXmlRequest(requests[0]?.body)).toBe(query.toXml());
		expect(requests[0]?.url).toBe('https://example.twinfield.com/webservices/processxml.asmx');
		expect(result.length).toBe(3);
		expect(result.columns.map((column) => column.field)).toEqual(COLUMNS);
		expect(result.columns.map((column) => column.type)).toEqual([
			'String',
			'Decimal',
			'Date',
			'String',
			'Value',
			'Datetime',
			'String',
			'String',
			'Decimal',
			'Number',
		]);

		const [first, second, draft] = [...result];

		if (first === undefined || second === undefined || draft === undefined) {
			throw new Error('Expected 3 rows.');
		}

		expect(first.string('fin.trs.head.code')).toBe('VRK');
		expect(first.int('fin.trs.head.number')).toBe(202600003);
		expect(first.date('fin.trs.head.date')).toBe('2026-02-25');
		expect(first.period('fin.trs.head.yearperiod')).toEqual({ year: 2026, number: 2 });
		expect(first.amount('fin.trs.line.valuesigned')).toBe('121.00');
		expect(second.amount('fin.trs.line.valuesigned')).toBe('-100.00');
		expect(first.dateTime('fin.trs.head.modified')).toBe('2026-02-25T12:33:50Z');
		expect(first.string('fin.trs.head.status')).toBe('final');
		expect(first.displayName('fin.trs.head.status')).toBe('Definitief');
		expect(first.displayName('fin.trs.head.code')).toBeNull();
		expect(first.nullableString('fin.trs.line.description')).toBe('Invoice 2026-003');
		expect(second.nullableString('fin.trs.line.description')).toBeNull();
		expect(first.nullableDecimal('fin.trs.line.quantity')).toBeNull();
		expect(second.nullableDecimal('fin.trs.line.quantity')).toBe('2.5');
		expect(first.int('fin.trs.head.year')).toBe(2026);
		expect(first.has('fin.trs.head.code')).toBe(true);
		expect(first.has('fin.trs.line.dim1')).toBe(false);
		expect(first.values()['fin.trs.head.code']).toBe('VRK');

		expect(first.company).toEqual(company);
		expect(first.transactionLine).toEqual({ company, dayBook: 'VRK', number: 202600003, line: 1 });
		expect(second.transactionLine?.line).toBe(2);
		expect(transactionOfLine(first.transactionLine ?? fail())).toEqual({ company, dayBook: 'VRK', number: 202600003 });
		expect(sameTransactionLine(first.transactionLine ?? fail(), second.transactionLine ?? fail())).toBe(false);
		expect(sameTransactionLine(first.transactionLine ?? fail(), { ...(first.transactionLine ?? fail()) })).toBe(true);

		expect(draft.int('fin.trs.head.number')).toBe(-1);
		expect(isDraftLine(draft.transactionLine ?? fail())).toBe(true);
		expect(() => transactionOfLine(draft.transactionLine ?? fail())).toThrow(
			new TypeError('Line 1 of a draft transaction in day book BNK has no transaction number yet.'),
		);
	});

	it('checks the field and type of a reader', async () => {
		const { twinfield } = client(xmlResponse(transactionLines));
		const row =
			(
				await twinfield
					.browse('030_3')
					.columns(...COLUMNS)
					.get()
			).rows[1] ?? fail();

		expect(() => row.string('fin.trs.line.dim1')).toThrow('fin.trs.line.dim1 is not a column of the browse result');
		expect(() => row.amount('fin.trs.head.code')).toThrow(
			new TypeError('fin.trs.head.code is a String column, not Value.'),
		);
		expect(() => row.date('fin.trs.head.modified')).toThrow(TypeError);
		expect(() => row.int('fin.trs.line.valuesigned')).toThrow('not Number or Decimal');
		expect(() => row.string('fin.trs.line.description')).toThrow(
			new UnexpectedResponseError('fin.trs.line.description is empty.'),
		);
	});

	it('checks the values of a row', async () => {
		const cells: Record<string, [string, string]> = {
			'fin.trs.head.number': ['Decimal', '2.5'],
			'fin.trs.line.quantity': ['Decimal', '1e3'],
			'fin.trs.line.valuesigned': ['Value', '1.234'],
			'fin.trs.head.date': ['Date', '20260230'],
			'fin.trs.head.modified': ['Datetime', '20260225243350'],
			'fin.trs.head.yearperiod': ['String', '2026-02'],
			'fin.trs.line.matchdate': ['Date', ''],
		};
		const th = Object.entries(cells)
			.map(([field, [type]]) => `<td label="" hideforuser="false" type="${type}">${field}</td>`)
			.join('');
		const tds = Object.values(cells)
			.map(([, value]) => `<td>${value}</td>`)
			.join('');
		const { twinfield } = client(
			processXmlResponse(
				`<browse result="1" first="1" last="1" total="1"><th>${th}</th><tr>${tds}<key><office>1000</office></key></tr></browse>`,
			),
		);
		const row =
			(
				await twinfield
					.browse('030_3')
					.columns(...Object.keys(cells))
					.get()
			).rows[0] ?? fail();

		expect(() => row.int('fin.trs.head.number')).toThrow(
			new UnexpectedResponseError('fin.trs.head.number is "2.5", expected a whole number.'),
		);
		expect(() => row.nullableDecimal('fin.trs.line.quantity')).toThrow('expected a number.');
		expect(() => row.amount('fin.trs.line.valuesigned')).toThrow('expected an amount.');
		expect(() => row.date('fin.trs.head.date')).toThrow('expected a date yyyymmdd.');
		expect(() => row.dateTime('fin.trs.head.modified')).toThrow('expected a date and time yyyymmddhhmmss.');
		expect(() => row.period('fin.trs.head.yearperiod')).toThrow(
			new UnexpectedResponseError('fin.trs.head.yearperiod is "2026-02", expected a period yyyy/pp.'),
		);
		expect(row.nullableDate('fin.trs.line.matchdate')).toBeNull();
		expect(() => row.date('fin.trs.line.matchdate')).toThrow('fin.trs.line.matchdate is empty.');
		expect(row.transactionLine).toBeNull();
	});

	it('reads totals without transaction line', async () => {
		const { twinfield } = client(xmlResponse(totals));
		const result = await twinfield
			.browse(BrowseCode.AnnualReportTotals)
			.columns('fin.trs.line.dim1', 'fin.trs.line.basevaluesigned')
			.get();

		expect(result.length).toBe(2);
		expect(result.rows[0]?.transactionLine).toBeNull();
		expect(result.rows[0]?.string('fin.trs.line.dim1')).toBe('1300');
		expect(result.rows[1]?.amount('fin.trs.line.basevaluesigned')).toBe('-726.47');
	});

	it('reads an empty result', async () => {
		const { twinfield } = client(xmlResponse(empty));
		const result = await twinfield.browse('030_3').columns('fin.trs.head.code').get();

		expect(result.length).toBe(0);
		expect(result.rows).toEqual([]);
	});

	it('throws the error of Twinfield', async () => {
		const { twinfield } = client(xmlResponse(unknownField));

		await expect(twinfield.browse('030_3').columns('fin.trs.nope').get()).rejects.toThrow(
			expect.objectContaining({ name: 'ProcessXmlError', message: expect.stringContaining('fin.trs.nope') }),
		);
	});

	it('throws for an unexpected response', async () => {
		const cases: [string, string, string][] = [
			[otherCompany, 'fin.trs.head.code', 'tr[1]/key/office is 1001, expected the company of the client, 1000.'],
			[incomplete, 'fin.trs.head.code', 'Twinfield returned rows 1 to 1 of 2 (1 rows), expected all rows.'],
			[empty, 'fin.trs.head.number', 'Asked for the columns fin.trs.head.number, got fin.trs.head.code.'],
			[unknownType, 'fin.trs.line.valuesigned', '@type is "Money"'],
		];

		for (const [fixture, column, message] of cases) {
			const { twinfield } = client(xmlResponse(fixture));

			await expect(twinfield.browse('030_3').columns(column).get()).rejects.toThrow(
				expect.objectContaining({ name: 'UnexpectedResponseError', message: expect.stringContaining(message) }),
			);
		}
	});

	it('throws for an unexpected row', async () => {
		const th = '<th><td label="" hideforuser="false" type="String">fin.trs.head.code</td></th>';
		const browse = (rows: string): Response =>
			processXmlResponse(`<browse result="1" first="1" last="1" total="1">${th}${rows}</browse>`);
		const cases: [Response, string][] = [
			[processXmlResponse('<read result="1"/>'), 'Expected a <browse> response, got <read>.'],
			[processXmlResponse(`<browse result="1" first="0" last="0" total="0"><th/></browse>`), 'got none.'],
			[browse('<tr><td>VRK</td><key><office>1000</office></key><x/></tr>'), 'contains <x>, expected <td> and <key>.'],
			[browse('<tr><td>VRK</td><td/><key><office>1000</office></key></tr>'), 'browse/tr[1] has 2 cells, expected 1.'],
			[browse('<tr><td>VRK</td></tr>'), 'browse/tr[1]/key is missing.'],
			[
				browse('<tr><td>VRK</td><key><office>1000</office><code>VRK</code></key></tr>'),
				'browse/tr[1]/key has code, expected code, number and line, or none of them.',
			],
			[
				browse('<tr><td>VRK</td><key><office>1000</office><code>VRK</code><number>0</number><line>1</line></key></tr>'),
				'browse/tr[1]/key/number is "0", expected a transaction number of 1 or more, or -1 for a draft.',
			],
			[
				browse('<tr><td>VRK</td><key><office>1000</office><code>VRK</code><number>1</number><line>0</line></key></tr>'),
				'browse/tr[1]/key/line is "0", expected a line number of 1 or more.',
			],
		];

		for (const [response, message] of cases) {
			const { twinfield } = client(response);
			const columns = message === 'got none.' ? ['fin.trs.head.number'] : ['fin.trs.head.code'];

			await expect(
				twinfield
					.browse('030_3')
					.columns(...columns)
					.get(),
			).rejects.toThrow(
				expect.objectContaining({ name: 'UnexpectedResponseError', message: expect.stringContaining(message) }),
			);
		}
	});

	it('reads a large result', async () => {
		const description = 'x'.repeat(1000);
		const rows = `<tr><td>${description}</td><key><office>1000</office></key></tr>`.repeat(2000);
		const { twinfield } = client(
			processXmlResponse(
				'<browse result="1" first="1" last="2000" total="2000"><th>' +
					`<td label="" hideforuser="false" type="String">fin.trs.line.description</td></th>${rows}</browse>`,
			),
		);
		const result = await twinfield.browse('030_3').columns('fin.trs.line.description').get();

		expect(result.length).toBe(2000);
		expect(result.rows[1999]?.string('fin.trs.line.description')).toBe(description);
	});

	const codeFixtures = import.meta.glob<string>('/node_modules/@solvebeam/twinfield-fixtures/soap/browse-[0-9]*.xml', {
		query: '?raw',
		import: 'default',
		eager: true,
	});

	it.each(Object.entries(codeFixtures))('reads every value of %s', async (file, fixture) => {
		const code = /browse-(.+)\.xml$/.exec(file)?.[1] ?? fail();
		const fields = [
			...fixture.matchAll(/type=&quot;\w+&quot;&gt;([^&]+)&lt;\/td&gt;|type="\w+"&gt;([^&]+)&lt;\/td&gt;/g),
		];
		const columns = fields.map((match) => match[1] ?? match[2] ?? fail());
		const { twinfield } = client(xmlResponse(fixture));
		const result = await twinfield
			.browse(code)
			.columns(...columns)
			.get();

		expect(columns.length).toBeGreaterThan(0);
		expect(result.columns.map((column) => column.field)).toEqual(columns);

		for (const row of result) {
			expect(row.company).toEqual(company);
			expect(readAll(row, result.columns)).toHaveLength(columns.length);
		}
	});
});

describe('browseDefinitions', () => {
	it('reads a browse definition', async () => {
		const { twinfield, requests } = client(xmlResponse(definition030));
		const definition = await twinfield.browseDefinitions.get(BrowseCode.GeneralLedgerDetailsV3);

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<read><type>browse</type><office>1000</office><code>030_3</code></read>',
		);
		expect(definition.company).toEqual(company);
		expect(definition.code).toBe('030_3');
		expect(definition.name).toBe('Grootboek (details) (v3)');
		expect(definition.visible).toBe(false);
		expect(definition.columns).toHaveLength(51);
		expect(definition.columns.find((column) => column.field === 'fin.trs.head.yearperiod')).toEqual({
			id: 5,
			field: 'fin.trs.head.yearperiod',
			label: 'Jaar/periode (JJJJ/PP)',
			visible: false,
			ask: true,
			operator: 'between',
			from: null,
			to: null,
		});
		expect(definition.columns.find((column) => column.field === 'fin.trs.head.status')).toMatchObject({
			operator: 'equal',
			from: 'normal',
			to: null,
		});
		expect(definition.columns.filter((column) => column.ask).map((column) => column.field)).toEqual([
			'fin.trs.head.yearperiod',
			'fin.trs.head.status',
			'fin.trs.head.inpdate',
			'fin.trs.head.modified',
			'fin.trs.line.dim1',
			'fin.trs.line.dim2',
			'fin.trs.line.dim3',
			'fin.trs.head.regime',
			'fin.trs.head.reportingstructure',
		]);
	});

	it('throws for an unknown browse code', async () => {
		const { twinfield } = client(xmlResponse(definitionUnknown));

		await expect(twinfield.browseDefinitions.get('999')).rejects.toThrow(ProcessXmlError);
		await expect(twinfield.browseDefinitions.get('')).rejects.toThrow(TypeError);
		await expect(client().withoutCompany.browseDefinitions.get('030_3')).rejects.toThrow(CompanyError);
	});

	it('throws for an unexpected definition', async () => {
		const cases: [string, string, string][] = [
			['000', '<read result="1"/>', 'Expected a <browse> response, got <read>.'],
			[
				'000',
				'<browse result="1"><office>1001</office></browse>',
				'Asked for a browse definition of company 1000, got 1001.',
			],
			[
				'000',
				'<browse result="1"><office>1000</office><code>000</code><columns code="010"/></browse>',
				'browse/columns/@code is 010, expected 000.',
			],
			[
				'000',
				'<browse result="1"><office>1000</office><code>010</code><name>a</name><shortname>a</shortname>' +
					'<visible>true</visible><columns code="010"/></browse>',
				'Asked for browse definition 000, got 010.',
			],
		];

		for (const [code, xml, message] of cases) {
			const { twinfield } = client(processXmlResponse(xml));

			await expect(twinfield.browseDefinitions.get(code)).rejects.toThrow(new UnexpectedResponseError(message));
		}
	});

	it('lists browse fields', async () => {
		const { twinfield, requests } = client(xmlResponse(browseFields));
		const fields = await twinfield.browseDefinitions.fields();
		const byCode = new Map(fields.map((field) => [field.code, field]));

		expect(processXmlRequest(requests[0]?.body)).toBe('<list><type>browsefields</type></list>');
		expect(fields).toHaveLength(9);
		expect(byCode.get('fin.trs.head.status')).toMatchObject({ dataType: 'special', finder: null });
		expect(byCode.get('fin.trs.head.status')?.options.map((option) => option.value)).toEqual([
			'draft',
			'temporary',
			'final',
			'inuse',
			'normal',
		]);
		expect(byCode.get('fin.trs.head.status')?.options[0]?.name).toBe('Klad');
		expect(byCode.get('fin.trs.head.code')).toMatchObject({ finder: 'TRS', options: [] });
		expect(byCode.get('fin.trs.head.modified')?.dataType).toBe('datetime');
		expect(byCode.get('fin.rmd.detail.remindcount')?.dataType).toBe('long');
		expect(byCode.get('fin.trs.head.bankcode')?.options[0]?.name).toBeNull();
	});

	it('reads an error or another response instead of browse fields', async () => {
		const { twinfield } = client(
			processXmlResponse('<list result="0" msg="Geen toegang." msgtype="error"/>'),
			processXmlResponse('<list result="1"/>'),
			processXmlResponse('not xml'),
		);

		await expect(twinfield.browseDefinitions.fields()).rejects.toThrow(
			expect.objectContaining({ name: 'ProcessXmlError', message: 'list: Geen toegang.' }),
		);
		await expect(twinfield.browseDefinitions.fields()).rejects.toThrow(
			'Expected a <browsefields> response, got <list>.',
		);
		await expect(twinfield.browseDefinitions.fields()).rejects.toThrow('does not contain valid XML');
	});

	const definitionFiles = import.meta.glob<string>('/node_modules/@solvebeam/twinfield-browse-definitions/*.xml', {
		query: '?raw',
		import: 'default',
		eager: true,
	});

	it('has a definition file for each browse code, and the browse fields', () => {
		const files = Object.keys(definitionFiles).map((file) => file.replace(/^.*\//, ''));

		expect(files.sort()).toEqual(
			[...Object.values(BrowseCode).map((code) => `${code}.xml`), 'browsefields.xml'].sort(),
		);
	});

	it.each(Object.values(BrowseCode))('reads the definition of browse code %s', async (code) => {
		const file = definitionFiles[`/node_modules/@solvebeam/twinfield-browse-definitions/${code}.xml`] ?? fail();
		const { twinfield } = client(processXmlResponse(file.replace(/^<\?xml[^>]*>\s*/, '')));
		const definition = await twinfield.browseDefinitions.get(code);

		expect(definition.code).toBe(code);
		expect(definition.columns.length).toBeGreaterThan(0);
		expect(browseCodeLabel(code)).not.toBe('');
	});

	it('reads all browse fields', async () => {
		const file = definitionFiles['/node_modules/@solvebeam/twinfield-browse-definitions/browsefields.xml'] ?? fail();
		const { twinfield } = client(processXmlResponse(file.replace(/^<\?xml[^>]*>\s*/, '')));

		expect((await twinfield.browseDefinitions.fields()).length).toBeGreaterThan(100);
	});
});

function fail(): never {
	throw new Error('Unexpected undefined.');
}

describe('browseCodeLabel', () => {
	it('gives the description of the documentation', () => {
		expect(browseCodeLabel(BrowseCode.GeneralLedgerDetailsV3)).toBe('General Ledger (details) (v3)');
	});
});
