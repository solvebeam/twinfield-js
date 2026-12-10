import count from '@solvebeam/twinfield-fixtures/soap/declarations-count.xml?raw';
import ictReturnXbrl from '@solvebeam/twinfield-fixtures/soap/declarations-ict-return-xbrl.xml?raw';
import ictReturnXml from '@solvebeam/twinfield-fixtures/soap/declarations-ict-return-xml.xml?raw';
import list from '@solvebeam/twinfield-fixtures/soap/declarations-list.xml?raw';
import listEmpty from '@solvebeam/twinfield-fixtures/soap/declarations-list-empty.xml?raw';
import listInvalidCode from '@solvebeam/twinfield-fixtures/soap/declarations-list-invalid-code.xml?raw';
import listInvalidStep from '@solvebeam/twinfield-fixtures/soap/declarations-list-invalid-step.xml?raw';
import listInvalidType from '@solvebeam/twinfield-fixtures/soap/declarations-list-invalid-type.xml?raw';
import listWithoutExtraInformation from '@solvebeam/twinfield-fixtures/soap/declarations-list-without-extra-information.xml?raw';
import paymentReferenceEmpty from '@solvebeam/twinfield-fixtures/soap/declarations-payment-reference-empty.xml?raw';
import paymentReferenceInvalidType from '@solvebeam/twinfield-fixtures/soap/declarations-payment-reference-invalid-document-type.xml?raw';
import setToRejectedError from '@solvebeam/twinfield-fixtures/soap/declarations-set-to-rejected-error.xml?raw';
import setToSent from '@solvebeam/twinfield-fixtures/soap/declarations-set-to-sent.xml?raw';
import taxGroupReturnXbrl from '@solvebeam/twinfield-fixtures/soap/declarations-tax-group-return-xbrl.xml?raw';
import unknownDocument from '@solvebeam/twinfield-fixtures/soap/declarations-unknown-document.xml?raw';
import vatReturnPaymentReference from '@solvebeam/twinfield-fixtures/soap/declarations-vat-return-payment-reference.xml?raw';
import vatReturnXbrl from '@solvebeam/twinfield-fixtures/soap/declarations-vat-return-xbrl.xml?raw';
import vatReturnXml from '@solvebeam/twinfield-fixtures/soap/declarations-vat-return-xml.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	ClassicServiceFaultError,
	CompanyError,
	DeclarationError,
	DeclarationType,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { parseXmlDocument } from '../../src/process-xml/xml-node.js';
import { mockFetch, organisation, staticTokens, xmlResponse } from '../helpers.js';

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { declarations: twinfield.company('1000').declarations, requests };
}

/** The SOAP body of a request, without the envelope. */
function body(request: { body: string } | undefined): string {
	return /<soap:Body>(.*)<\/soap:Body>/s.exec(request?.body ?? '')?.[1] ?? '';
}

/** An empty list, as Twinfield gives it for an unknown company, for another operation. */
function emptyList(operation: string): Response {
	return xmlResponse(listEmpty.replaceAll('GetAllSummaries', operation));
}

describe('declarations', () => {
	it('lists the returns of a company', async () => {
		const { declarations, requests } = client(xmlResponse(list));

		const returns = await declarations.list({ year: 2025 });

		expect(returns).toHaveLength(3);
		expect(returns[0]).toEqual({
			id: 6679,
			type: DeclarationType.VatTurnover,
			name: 'Hzc-nnqwmgpg 5983 eoo',
			year: 7039,
			period: 'phy',
			status: { step: 'approved', description: 'Qsoenrchohn', extraInformation: null },
			assignee: { code: 'NCEPA', name: 'Kbwyj Hpswgc' },
			company: { organisation, code: '6443' },
			companyName: 'THR Bnwhvehysa Uhaug',
		});
		expect(requests[0]?.url).toMatch(/\/webservices\/declarations\.asmx$/);
		expect(requests[0]?.headers.get('SOAPAction')).toContain(
			'http://www.twinfield.com/GetRangeOfSummariesByDeclarationYear',
		);
		expect(body(requests[0])).toBe(
			'<GetRangeOfSummariesByDeclarationYear><companyCode>1000</companyCode><declarationYear>2025</declarationYear>' +
				'<startIndex>0</startIndex><count>100</count></GetRangeOfSummariesByDeclarationYear>',
		);
		expect(requests[0]?.body).toContain('<CompanyCode>1000</CompanyCode>');
	});

	it('lists all returns of a company', async () => {
		const { declarations, requests } = client(xmlResponse(listEmpty));

		expect(await declarations.all()).toEqual([]);
		expect(body(requests[0])).toBe('<GetAllSummaries><companyCode>1000</companyCode></GetAllSummaries>');
	});

	it('lists a page', async () => {
		const { declarations, requests } = client(emptyList('GetRangeOfSummaries'));

		await declarations.list({ offset: 200, limit: 50 });

		expect(body(requests[0])).toBe(
			'<GetRangeOfSummaries><companyCode>1000</companyCode><startIndex>200</startIndex><count>50</count>' +
				'</GetRangeOfSummaries>',
		);
	});

	it('lists returns modified since a moment with its time zone', async () => {
		const { declarations, requests } = client(
			emptyList('GetRangeOfSummariesSinceModified'),
			emptyList('GetRangeOfSummariesByDeclarationYearAndSinceModified'),
		);

		await declarations.list({ modifiedSince: '2026-11-06T11:07:46+01:00' });
		await declarations.list({ year: 2026, modifiedSince: new Date('2026-10-01T00:00:00Z') });

		expect(body(requests[0])).toBe(
			'<GetRangeOfSummariesSinceModified><companyCode>1000</companyCode><startIndex>0</startIndex>' +
				'<count>100</count><modifiedSince>2026-11-06T11:07:46+01:00</modifiedSince>' +
				'</GetRangeOfSummariesSinceModified>',
		);
		expect(body(requests[1])).toBe(
			'<GetRangeOfSummariesByDeclarationYearAndSinceModified><companyCode>1000</companyCode>' +
				'<declarationYear>2026</declarationYear><startIndex>0</startIndex><count>100</count>' +
				'<modifiedSince>2026-10-01T00:00:00.000Z</modifiedSince>' +
				'</GetRangeOfSummariesByDeclarationYearAndSinceModified>',
		);
	});

	it('lists the returns of the organisation, with the company in the header', async () => {
		const { declarations, requests } = client(
			xmlResponse(listEmpty),
			emptyList('GetRangeOfSummariesByDeclarationYear'),
		);

		await declarations.allForOrganisation();
		await declarations.listForOrganisation({ year: 2026 });

		expect(body(requests[0])).toBe('<GetAllSummaries><companyCode>*</companyCode></GetAllSummaries>');
		expect(requests[0]?.body).toContain('<CompanyCode>1000</CompanyCode>');
		expect(body(requests[1])).toContain('<GetRangeOfSummariesByDeclarationYear><companyCode>*</companyCode>');
	});

	it('reads a return without extra information', async () => {
		const [summary] = await client(xmlResponse(listWithoutExtraInformation)).declarations.all();

		expect(summary?.status).toEqual({ step: 'approved', description: 'Goedgekeurd', extraInformation: null });
	});

	it('throws on an unknown status step or type', async () => {
		await expect(client(xmlResponse(listInvalidStep)).declarations.all()).rejects.toThrow(
			new UnexpectedResponseError(
				'GetAllSummariesResponse/vatReturn/DeclarationSummary[1]/Status/StepIndex is not a status step from 1 to 8: "9".',
			),
		);
		await expect(client(xmlResponse(listInvalidType)).declarations.all()).rejects.toThrow('DocumentCode is not one of');
	});

	it('throws on an empty name', async () => {
		const response = xmlResponse(listWithoutExtraInformation.replace('<Code>JDOE</Code>', '<Code></Code>'));

		await expect(client(response).declarations.all()).rejects.toThrow(
			'GetAllSummariesResponse/vatReturn/DeclarationSummary[1]/Assignee/Code is empty.',
		);
	});

	it('throws the error messages', async () => {
		const error = await client(xmlResponse(listInvalidCode))
			.declarations.all()
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(DeclarationError);
		expect(error).toMatchObject({
			message: 'GetAllSummaries: Deze code bestaat niet. (InvalidCode)',
			operation: 'GetAllSummaries',
			messages: [{ type: 'Error', code: 'InvalidCode', text: 'Deze code bestaat niet.', parameters: [null] }],
		});
	});

	it('counts more errors in the message, and ignores warnings', async () => {
		const message = (type: string, code: string) =>
			`<MessageOfLoadMessage><Type>${type}</Type><Text>${code}</Text><Code>${code}</Code>` +
			'<Parameters><string>modifiedSince</string></Parameters></MessageOfLoadMessage>';
		const xml = listInvalidCode.replace(
			/<GetAllSummariesResult>.*<\/GetAllSummariesResult>/,
			`<GetAllSummariesResult>${message('Error', 'InvalidParameter')}${message('Warning', 'NotSupported')}${message('Error', 'NoAccess')}</GetAllSummariesResult>`,
		);

		const error = await client(xmlResponse(xml))
			.declarations.all()
			.catch((error: unknown) => error);

		expect((error as DeclarationError).message).toBe(
			'GetAllSummaries: InvalidParameter (InvalidParameter) (and 1 more errors)',
		);
		expect((error as DeclarationError).messages.map((item) => item.parameters)).toEqual([
			['modifiedSince'],
			['modifiedSince'],
		]);
		expect(() => new DeclarationError('GetAllSummaries', [])).toThrow(TypeError);
	});

	it('counts the returns', async () => {
		const { declarations, requests } = client(xmlResponse(count));

		expect(await declarations.count()).toBe(9);
		expect(body(requests[0])).toBe(
			'<GetNumberOfDeclarations><companyCode>1000</companyCode></GetNumberOfDeclarations>',
		);
	});

	it('downloads a VAT return as XBRL', async () => {
		const { declarations, requests } = client(xmlResponse(vatReturnXbrl));

		const xml = await declarations.vatReturnXbrl(2909, true);
		const root = parseXmlDocument(xml);

		expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<xbrli:xbrl ')).toBe(true);
		expect(root.name).toBe('xbrli:xbrl');
		expect(root.attributes['xmlns:xbrli']).toBe('http://www.xbrl.org/2003/instance');
		expect(xml).not.toContain('twinfield.com');
		expect(xml).not.toContain('soap');
		expect(body(requests[0])).toBe(
			'<GetVatReturnAsXbrl><documentId>2909</documentId><isMessageIdRequired>true</isMessageIdRequired>' +
				'</GetVatReturnAsXbrl>',
		);
	});

	it('downloads a VAT return as XML without namespace', async () => {
		const xml = await client(xmlResponse(vatReturnXml)).declarations.vatReturnXml(2909);
		const root = parseXmlDocument(xml);

		expect(root.name).toBe('AangifteOmzetbelasting');
		expect(root.attributes.xmlns).toBe('');
		expect(xml).toContain('<OBNummer>361008686O48</OBNummer>');
	});

	it('downloads an ICT return', async () => {
		const { declarations, requests } = client(xmlResponse(ictReturnXbrl), xmlResponse(ictReturnXml));

		expect(parseXmlDocument(await declarations.ictReturnXbrl(11926)).name).toMatch(/:xbrl$/);
		expect(body(requests[0])).toContain('<isMessageIdRequired>false</isMessageIdRequired>');

		const root = parseXmlDocument(await declarations.ictReturnXml(11926));

		expect(root.name).toBe('OpgaafICP');
		expect(root.attributes.xmlns).toBe('http://xml.belastingdienst.nl/schemas/ICP/2010/01');
	});

	it('downloads a tax group return', async () => {
		const { declarations, requests } = client(
			xmlResponse(taxGroupReturnXbrl),
			xmlResponse(vatReturnXml.replaceAll('GetVatReturnAsXml', 'GetTaxGroupVatReturnAsXml')),
		);

		expect(parseXmlDocument(await declarations.taxGroupVatReturnXbrl(11934)).name).toMatch(/:xbrl$/);
		expect(requests[0]?.headers.get('SOAPAction')).toContain('http://www.twinfield.com/GetTaxGroupVatReturnAsXbrl');
		expect(parseXmlDocument(await declarations.taxGroupVatReturnXml(11934)).name).toBe('AangifteOmzetbelasting');
		expect(body(requests[1])).toBe(
			'<GetTaxGroupVatReturnAsXml><documentId>11934</documentId></GetTaxGroupVatReturnAsXml>',
		);
	});

	it('declares the namespaces of the SOAP response the document uses', async () => {
		const xml = vatReturnXml
			.replace(
				'<AangifteOmzetbelasting xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns="" ',
				'<AangifteOmzetbelasting xsi:type="x" ',
			)
			.replace('<OBNummer>', '<soap:OBNummer>')
			.replace('</OBNummer>', '</soap:OBNummer>');

		const document = await client(xmlResponse(xml)).declarations.vatReturnXml(2909);
		const root = parseXmlDocument(document);

		expect(root.attributes).toMatchObject({
			xmlns: 'http://www.twinfield.com/',
			'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
			'xmlns:soap': 'http://schemas.xmlsoap.org/soap/envelope/',
			'xsi:type': 'x',
		});
		expect(root.attributes['xmlns:xsd']).toBeUndefined();
	});

	it.each([
		['empty', '<vatReturn/>', 'GetVatReturnAsXmlResponse/vatReturn is empty.'],
		['text', '<vatReturn>text</vatReturn>', 'must contain one XML document, got other content.'],
		['two documents', '<vatReturn><a/><b/></vatReturn>', 'must contain one XML document, got other content.'],
	])('throws when the return is %s', async (_name, vatReturn, message) => {
		const xml = vatReturnXml.replace(/<vatReturn>.*<\/vatReturn>/s, vatReturn);

		await expect(client(xmlResponse(xml)).declarations.vatReturnXml(2909)).rejects.toThrow(message);
	});

	it('gives the payment reference', async () => {
		const { declarations, requests } = client(
			xmlResponse(vatReturnPaymentReference),
			xmlResponse(paymentReferenceEmpty),
			xmlResponse(
				vatReturnPaymentReference.replaceAll('GetVatReturnPaymentReference', 'GetTaxGroupVatReturnPaymentReference'),
			),
		);

		expect(await declarations.vatReturnPaymentReference(2909)).toBe('9096427548239821+');
		expect(body(requests[0])).toBe(
			'<GetVatReturnPaymentReference><documentId>2909</documentId></GetVatReturnPaymentReference>',
		);
		expect(await declarations.vatReturnPaymentReference(10838)).toBeNull();
		expect(await declarations.taxGroupVatReturnPaymentReference(11934)).toBe('9096427548239821+');
	});

	it('throws when the type has no payment reference', async () => {
		await expect(
			client(xmlResponse(paymentReferenceInvalidType)).declarations.vatReturnPaymentReference(11926),
		).rejects.toThrow('(InvalidDocumentType)');
	});

	it('throws a SOAP fault for an unknown document', async () => {
		const error = await client(xmlResponse(unknownDocument, { status: 500 }))
			.declarations.vatReturnXbrl(999999)
			.catch((error: unknown) => error);

		expect(error).toBeInstanceOf(ClassicServiceFaultError);
		expect(error).toMatchObject({ errorCode: '100', source: 'GetDeclarationXbrl' });
	});

	it('throws when the response is for another operation', async () => {
		await expect(client(xmlResponse(count)).declarations.vatReturnXml(1)).rejects.toThrow(
			new UnexpectedResponseError('Expected <GetVatReturnAsXmlResponse>, got <GetNumberOfDeclarationsResponse>.'),
		);
	});

	it('sets the status', async () => {
		const { declarations, requests } = client(
			xmlResponse(setToSent),
			xmlResponse(setToSent.replaceAll('SetToSent', 'SetToApproved')),
		);

		await declarations.setToSent(2909);
		await declarations.setToApproved(2909);

		expect(requests[0]?.headers.get('SOAPAction')).toContain('http://www.twinfield.com/SetToSent');
		expect(body(requests[0])).toBe('<SetToSent><documentId>2909</documentId></SetToSent>');
		expect(body(requests[1])).toBe('<SetToApproved><documentId>2909</documentId></SetToApproved>');
	});

	it('throws when the status cannot change', async () => {
		const { declarations, requests } = client(xmlResponse(setToRejectedError));

		const error = await declarations.setToRejected(2909, 'Wrong amount & period').catch((error: unknown) => error);

		expect((error as DeclarationError).messages[0]?.code).toBe('StartStatusInCorrectForTransition');
		expect(body(requests[0])).toBe(
			'<SetToRejected><documentId>2909</documentId><reason>Wrong amount &amp; period</reason></SetToRejected>',
		);
	});

	it.each([
		['a blank reason', (d: Declarations) => d.setToRejected(2909, ' '), TypeError],
		['a negative offset', (d: Declarations) => d.list({ offset: -1 }), RangeError],
		['a limit of 0', (d: Declarations) => d.list({ limit: 0 }), RangeError],
		['year 0', (d: Declarations) => d.list({ year: 0 }), RangeError],
		['a moment without zone', (d: Declarations) => d.list({ modifiedSince: '2026-01-01T00:00:00' }), TypeError],
		['document ID 0', (d: Declarations) => d.vatReturnXml(0), RangeError],
	])('refuses %s without sending', async (_name, call, ErrorClass) => {
		const { declarations, requests } = client();

		await expect(call(declarations)).rejects.toBeInstanceOf(ErrorClass);
		expect(requests).toHaveLength(0);
	});

	it('needs a company', async () => {
		const declarations = new Twinfield({ tokens: staticTokens(), fetch: mockFetch().fetch }).declarations;

		await expect(declarations.listForOrganisation()).rejects.toBeInstanceOf(CompanyError);
		await expect(declarations.allForOrganisation()).rejects.toBeInstanceOf(CompanyError);
	});
});

type Declarations = ReturnType<typeof client>['declarations'];
