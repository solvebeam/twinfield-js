import listOffices from '@solvebeam/twinfield-fixtures/soap/processxml-list-offices.xml?raw';
import missingResult from '@solvebeam/twinfield-fixtures/soap/processxml-missing-result.xml?raw';
import noResultElement from '@solvebeam/twinfield-fixtures/soap/processxml-no-result-element.xml?raw';
import transactionsError from '@solvebeam/twinfield-fixtures/soap/processxml-transactions-error.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	element,
	ProcessXmlError,
	ProcessXmlResult,
	Twinfield,
	UnexpectedResponseError,
	type XmlReader,
} from '../../src/index.js';
import { normalizeProcessXmlRequest } from '../../src/process-xml/process-xml.js';
import { parseXmlDocument, textContent } from '../../src/process-xml/xml-node.js';
import { mockFetch, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens: staticTokens(), fetch }), requests };
}

/** The `xmlRequest` as Twinfield receives it, unescaped. */
function xmlRequest(body: string): string {
	const match = /<xmlRequest>(.*)<\/xmlRequest>/s.exec(body);

	return (match?.[1] ?? '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
}

function processXmlResponse(result: string): Response {
	const escaped = result.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

	return xmlResponse(
		'<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
			'<soap:Body><ProcessXmlStringResponse xmlns="http://www.twinfield.com/">' +
			`<ProcessXmlStringResult>${escaped}</ProcessXmlStringResult>` +
			'</ProcessXmlStringResponse></soap:Body></soap:Envelope>',
	);
}

describe('processXml', () => {
	it('sends the request with the company of the client', async () => {
		const { twinfield, requests } = client(xmlResponse(listOffices));

		const result = await twinfield.company('1000').processXml('<list><type>offices</type></list>');

		expect(result.successful).toBe(true);
		expect(requests[0]?.url).toBe('https://example.twinfield.com/webservices/processxml.asmx');
		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/ProcessXmlString');
		expect(requests[0]?.body).toContain(
			'<Header><AccessToken>token-123</AccessToken><CompanyCode>1000</CompanyCode></Header>',
		);
		expect(xmlRequest(requests[0]?.body ?? '')).toBe('<list><type>offices</type></list>');
	});

	it('removes the declaration, comments and whitespace between elements', async () => {
		const { twinfield, requests } = client(xmlResponse(listOffices));

		await twinfield.processXml(
			'<?xml version="1.0"?>\n<!-- offices -->\n<read>\n  <type>dimensions</type>\n  <!-- c -->\n' +
				'  <code>A &amp; B</code>\n  <name> keeps  spaces </name>\n  <x><![CDATA[<raw>]]></x>\n</read>\n',
		);

		expect(xmlRequest(requests[0]?.body ?? '')).toBe(
			'<read><type>dimensions</type><code>A &amp; B</code><name> keeps  spaces </name><x>&lt;raw&gt;</x></read>',
		);
	});

	it('accepts a fragment built with element()', async () => {
		const { twinfield, requests } = client(xmlResponse(listOffices));

		await twinfield.processXml(element('read', element('type', 'office'), element('code', 'A&B')));

		expect(xmlRequest(requests[0]?.body ?? '')).toBe('<read><type>office</type><code>A&amp;B</code></read>');
	});

	it('refuses invalid XML and the deprecated <general> root before sending', async () => {
		const { twinfield, requests } = client();

		await expect(twinfield.processXml('<read><type></read>')).rejects.toThrow(
			/^The ProcessXml request is not valid XML: .*closing tag/,
		);
		await expect(twinfield.processXml('')).rejects.toThrow(TypeError);
		await expect(twinfield.processXml('<a/><b/>')).rejects.toThrow('expected one root element, found 2');
		await expect(twinfield.processXml('<general><x/></general>')).rejects.toThrow(/<general> root element/);
		expect(requests).toHaveLength(0);
	});

	it('reads the result with attributes', async () => {
		const { twinfield } = client(xmlResponse(listOffices));

		const result = await twinfield.processXml('<list><type>offices</type></list>');
		const offices = result.reader().list('office');

		expect(offices.map((office) => [office.text(), office.attribute('name')])).toEqual([
			['1000', 'Example Holding B.V.'],
			['1001', 'Example Retail & Co B.V.'],
		]);
		expect(offices[1]?.path).toBe('offices/office[2]');
		expect(result.xml).toContain('<offices result="1">');
		expect(result.messages()).toEqual([]);
	});

	it('throws ProcessXmlError with the errors and their paths', async () => {
		const { twinfield } = client(xmlResponse(transactionsError));

		const error = await twinfield.processXml('<transactions/>').catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as ProcessXmlError).message).toBe(
			'transactions/transaction[2]/header/period: Period 2021/6 is closed.',
		);

		const { result } = error as ProcessXmlError;
		expect(result.successful).toBe(false);
		expect(result.messages().map(({ type, path, text }) => ({ type, path, text }))).toEqual([
			{
				type: 'warning',
				path: 'transactions/transaction[1]/header/date',
				text: 'The date is in another period.',
			},
			{ type: 'error', path: 'transactions/transaction[2]/header/period', text: 'Period 2021/6 is closed.' },
		]);
		expect(result.warnings()).toHaveLength(1);
		expect(result.errors()[0]?.node.children).toEqual(['2021/06']);
	});

	it('says so when a failed result has no message', () => {
		const result = ProcessXmlResult.fromXml('<read result="0"><a/><a/></read>');

		expect(() => result.throwIfFailed()).toThrow('Twinfield did not process the <read> request and gave no message.');
	});

	it('counts more errors in the message', () => {
		const result = ProcessXmlResult.fromXml(
			'<x result="0"><a msgtype="error" msg="One."/><a msgtype="error" msg="Two."/></x>',
		);

		expect(() => result.throwIfFailed()).toThrow('x/a[1]: One. (and 1 more errors)');
	});

	it('throws UnexpectedResponseError for a response it cannot use', async () => {
		await expect(client(xmlResponse(missingResult)).twinfield.processXml('<list/>')).rejects.toThrow(
			'The <offices> response has no valid result attribute: "".',
		);
		await expect(client(xmlResponse(noResultElement)).twinfield.processXml('<list/>')).rejects.toThrow(
			'ProcessXmlStringResponse/ProcessXmlStringResult is missing.',
		);
		await expect(client(processXmlResponse('not xml')).twinfield.processXml('<list/>')).rejects.toThrow(
			UnexpectedResponseError,
		);
		expect(() => ProcessXmlResult.fromXml('<x result="1"><a msgtype="info" msg="Hi"/></x>').messages()).toThrow(
			'x/a has a message with an unknown msgtype "info": Hi',
		);
	});

	it('decodes numeric character references', async () => {
		const { twinfield } = client(processXmlResponse('<office result="1"><name>Caf&#233; &#x263A;</name></office>'));

		expect((await twinfield.processXml('<read/>')).reader().string('name')).toBe('Café ☺');
	});
});

describe('parseXmlDocument', () => {
	it('decodes the XML entities and character references, and refuses HTML entities', () => {
		expect(textContent(parseXmlDocument('<a>&amp;&lt;&gt;&quot;&apos;&#233;&#xE9;<![CDATA[&nbsp;]]></a>'))).toBe(
			'&<>"\'éé&nbsp;',
		);
		expect(() => parseXmlDocument('<a>x&nbsp;y</a>')).toThrow('entity &nbsp; is not defined in XML');
		expect(() => normalizeProcessXmlRequest('<a b="&eacute;"/>')).toThrow(TypeError);
		expect(textContent(parseXmlDocument('<a>&#x1F600;&#9;</a>'))).toBe('😀\t');
		expect(() => normalizeProcessXmlRequest('<a>&#1;</a>')).toThrow(
			'character reference &#1; is not a character XML allows',
		);
	});
});

describe('XmlReader', () => {
	const reader = (xml: string): XmlReader => ProcessXmlResult.fromXml(xml).reader();

	it('reads values strictly, with the path in errors', () => {
		const root = reader(
			'<x result="1" status="active" n="-3" b="true"><s>text</s><e/><i>42</i><bool>false</bool>' +
				'<date>20250131</date><dt>20250131235959</dt><amount>12.5</amount><neg>-7</neg><zero>-0.00</zero></x>',
		);

		expect(root.string('s')).toBe('text');
		expect(root.nullableString('e')).toBeNull();
		expect(root.int('i')).toBe(42);
		expect(root.nullableInt('e')).toBeNull();
		expect(root.bool('bool')).toBe(false);
		expect(root.nullableBool('e')).toBeNull();
		expect(root.nullableDate('date')).toBe('2025-01-31');
		expect(root.nullableDate('e')).toBeNull();
		expect(root.dateTime('dt')).toBe('2025-01-31T23:59:59');
		expect(root.nullableDateTime('e')).toBeNull();
		expect(root.amount('amount')).toBe('12.50');
		expect(root.amount('neg')).toBe('-7.00');
		expect(root.amount('zero')).toBe('0.00');
		expect(root.enumAttribute('status', ['active', 'deleted'] as const)).toBe('active');
		expect(root.enum('s', ['text'] as const)).toBe('text');
		expect(root.nullableEnum('e', ['text'] as const)).toBeNull();
		expect(root.intAttribute('n')).toBe(-3);
		expect(root.boolAttribute('b')).toBe(true);
		expect(root.hasAttribute('n')).toBe(true);
		expect(root.nullableChild('missing')).toBeNull();

		expect(() => root.child('missing')).toThrow('x/missing is missing.');
		expect(() => root.string('e')).toThrow('x/e is empty.');
		expect(() => root.int('s')).toThrow('x/s is "text", expected an integer.');
		expect(() => root.bool('i')).toThrow('x/i is "42", expected a boolean (true or false).');
		expect(() => root.amount('s')).toThrow('x/s is "text", expected an amount with at most 2 decimals.');
		expect(() => root.enum('s', ['a', 'b'] as const)).toThrow('x/s is "text", expected one of a, b.');
		expect(() => root.attribute('missing')).toThrow('x/@missing is missing.');
		expect(() => root.intAttribute('b')).toThrow('x/@b is "true", expected an integer.');
		expect(() => root.boolAttribute('n')).toThrow('x/@n is "-3", expected a boolean (true or false).');
		expect(() => root.enumAttribute('status', ['deleted'] as const)).toThrow(
			'x/@status is "active", expected one of deleted.',
		);
	});

	it('refuses dates that do not exist', () => {
		const root = reader('<x result="1"><a>20250230</a><b>20250131246000</b><c>2025013</c><d>00010101</d></x>');

		expect(() => root.nullableDate('a')).toThrow('x/a is "20250230", expected a date yyyymmdd.');
		expect(() => root.dateTime('b')).toThrow('expected a date and time yyyymmddhhmmss');
		expect(() => root.nullableDate('c')).toThrow('expected a date yyyymmdd');
		expect(() => root.nullableDate('d')).toThrow('expected a date yyyymmdd');
	});

	it('reads lists and refuses other elements in them', () => {
		const root = reader('<x result="1"><one><item>a</item></one><mixed><item/><other/></mixed></x>');

		expect(
			root
				.child('one')
				.list('item')
				.map((item) => item.path),
		).toEqual(['x/one/item']);
		expect(() => root.child('mixed').list('item')).toThrow('x/mixed contains <other>, expected <item>.');
	});
});
