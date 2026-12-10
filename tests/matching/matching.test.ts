import auditTrail from '@solvebeam/twinfield-fixtures/rest/matching-audit-trail.json?raw';
import match from '@solvebeam/twinfield-fixtures/soap/matching-match.xml?raw';
import alreadyMatched from '@solvebeam/twinfield-fixtures/soap/matching-match-already-matched.xml?raw';
import undo from '@solvebeam/twinfield-fixtures/soap/matching-undo.xml?raw';
import undoDimensionNotFound from '@solvebeam/twinfield-fixtures/soap/matching-undo-dimension-not-found.xml?raw';
import undoNotFound from '@solvebeam/twinfield-fixtures/soap/matching-undo-not-found.xml?raw';
import reversalUndo from '@solvebeam/twinfield-fixtures/soap/reversal-transaction-undo.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	CompanyError,
	MatchCode,
	type MatchInput,
	type MatchingAuditTrailEvent,
	MatchingError,
	MatchNotFoundError,
	matchCodeDimensionType,
	ProcessXmlError,
	Twinfield,
	UnexpectedResponseError,
} from '../../src/index.js';
import { mockFetch, organisation, processXmlRequest, staticTokens, xmlResponse } from '../helpers.js';

const COMPANY_ID = 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9';
const AUDIT_TRAIL = `https://example.twinfield.com/Api/organisations/${organisation.id}/companies/${COMPANY_ID}/bookkeeping/audittrails/matching`;
const company = { organisation, code: '1000' };

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { matching: twinfield.company('1000', COMPANY_ID).matching, requests, twinfield };
}

function json(body: unknown): Response {
	return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
		status: 200,
		headers: { 'Content-Type': 'application/json' },
	});
}

/** The SOAP body of a request, without the envelope. */
function body(request: { body: string } | undefined): string {
	return /<soap:Body>(.*)<\/soap:Body>/s.exec(request?.body ?? '')?.[1] ?? '';
}

const partPayment: MatchInput = {
	matchCode: MatchCode.Customers,
	matchDate: '2026-11-10',
	lines: [
		{ dayBook: 'KAS', number: 202600014, line: 2 },
		{ dayBook: 'VRK', number: 202600070, line: 1, matchValue: '119' },
	],
};

describe('matching.match', () => {
	it('matches', async () => {
		const { matching, requests } = client(xmlResponse(match));

		await matching.match(partPayment);

		expect(processXmlRequest(requests[0]?.body)).toBe(
			'<match><set><office>1000</office><matchcode>170</matchcode><matchdate>20261110</matchdate><lines>' +
				'<line><transcode>KAS</transcode><transnumber>202600014</transnumber><transline>2</transline></line>' +
				'<line><transcode>VRK</transcode><transnumber>202600070</transnumber><transline>1</transline>' +
				'<matchvalue>119.00</matchvalue></line></lines></set></match>',
		);
	});

	it('sends write-offs and negative amounts on credit lines, and takes a transaction line reference', async () => {
		const { matching, requests } = client(xmlResponse(match));

		await matching.match({
			matchCode: MatchCode.Customers,
			matchDate: '2026-11-10',
			lines: [
				{ dayBook: 'KAS', number: 202600015, line: 2, matchValue: '-98.00' },
				{ company, dayBook: 'VRK', number: 202600071, line: 1, writeOff: { type: 'discount', amount: '2' } },
			],
		});

		expect(processXmlRequest(requests[0]?.body)).toContain('<matchvalue>-98.00</matchvalue>');
		expect(processXmlRequest(requests[0]?.body)).toContain(
			'<transline>1</transline><writeoff type="discount">2.00</writeoff></line>',
		);
	});

	it('refuses an invalid set before sending', async () => {
		const { matching, requests } = client();
		const [kas, vrk] = partPayment.lines;
		const set = (lines: MatchInput['lines']): MatchInput => ({ ...partPayment, lines });
		const cases: [MatchInput, string | ErrorConstructor][] = [
			[set([kas ?? fail()]), 'A match set needs at least two lines.'],
			[set([kas ?? fail(), kas ?? fail()]), 'Line 2 of KAS 202600014 is already in the match set.'],
			[set([kas ?? fail(), { dayBook: 'vrk', number: 1, line: 1 }]), TypeError],
			[
				set([kas ?? fail(), { dayBook: 'VRK', number: -1, line: 1 }]),
				'Transaction number must be a whole number of 1 or more',
			],
			[set([kas ?? fail(), { dayBook: 'VRK', number: 1, line: 0 }]), 'Line number must be a whole number of 1 or more'],
			[set([kas ?? fail(), { dayBook: 'VRK', number: 1, line: 1, matchValue: '0.00' }]), 'must not be zero'],
			[
				set([kas ?? fail(), { dayBook: 'VRK', number: 1, line: 1, writeOff: { type: 'writeoff', amount: '0' } }]),
				'A write-off amount must not be zero.',
			],
			[
				set([kas ?? fail(), { ...(vrk ?? fail()), company: { organisation, code: '2000' } }]),
				'is of company 2000, not 1000.',
			],
			[{ ...partPayment, matchDate: '10-11-2026' }, TypeError],
		];

		for (const [input, expected] of cases) {
			await expect(matching.match(input)).rejects.toThrow(expected);
		}

		expect(requests).toEqual([]);
	});

	it('throws when Twinfield refuses the match', async () => {
		const { matching } = client(xmlResponse(alreadyMatched));
		const error = await matching.match(partPayment).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(ProcessXmlError);
		expect((error as ProcessXmlError).message).toContain('Boekingsregel VRK:202600070:1 is al afgeletterd.');
	});

	it('throws on another root element', async () => {
		const { matching } = client(xmlResponse(reversalUndo));

		await expect(matching.match(partPayment)).rejects.toThrow(
			new UnexpectedResponseError('Expected a <match> response, got <reverse>.'),
		);
	});

	it('gives the dimension type of a match code', () => {
		expect(Object.values(MatchCode).map(matchCodeDimensionType)).toEqual(['BAS', 'DEB', 'CRD', 'PRJ']);
	});
});

describe('matching.undo', () => {
	it('undoes a match', async () => {
		const { matching, requests } = client(xmlResponse(undo));

		await matching.undo('DEB', '1000', 12);

		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/UndoMatch');
		expect(requests[0]?.url).toBe('https://example.twinfield.com/webservices/matching.asmx');
		expect(body(requests[0])).toBe(
			'<UndoMatch><office>1000</office><dimensionType>DEB</dimensionType><dimension>1000</dimension>' +
				'<matchNumber>12</matchNumber></UndoMatch>',
		);
	});

	it('throws MatchNotFoundError for an unknown match number', async () => {
		const { matching } = client(xmlResponse(undoNotFound));
		const error = await matching.undo('DEB', '1000', 999).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(MatchNotFoundError);
		expect(error).toMatchObject({
			message: 'UndoMatch: Afletternummer 999 is niet gevonden. (MatchNotFound)',
			messages: [{ type: 'Error', code: 'MatchNotFound', parameters: [] }],
		});
	});

	it('throws MatchingError for the other errors', async () => {
		const { matching } = client(xmlResponse(undoDimensionNotFound));
		const error = await matching.undo('DEB', '9999', 1).catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(MatchingError);
		expect(error).not.toBeInstanceOf(MatchNotFoundError);
		expect((error as MatchingError).messages[0]?.code).toBe('DimensionNotFoundByType');
	});

	it('throws on an unexpected response', async () => {
		const { matching } = client(
			xmlResponse(
				'<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>' +
					'<DeleteResponse xmlns="http://www.twinfield.com/"/></soap:Body></soap:Envelope>',
			),
		);

		await expect(matching.undo('DEB', '1000', 1)).rejects.toThrow(
			new UnexpectedResponseError('Expected <UndoMatchResponse>, got <DeleteResponse>.'),
		);
	});

	it('refuses an invalid undo before sending, and needs a company', async () => {
		const { matching, requests, twinfield } = client();

		await expect(matching.undo('DEB', '', 1)).rejects.toThrow(TypeError);
		await expect(matching.undo('', '1000', 1)).rejects.toThrow(TypeError);
		await expect(matching.undo('DEB', '1000', 0)).rejects.toThrow(RangeError);
		await expect(twinfield.matching.undo('DEB', '1000', 1)).rejects.toThrow(CompanyError);
		expect(requests).toEqual([]);
	});
});

describe('matching.auditTrail', () => {
	it('reads a page of the audit trail', async () => {
		const { matching, requests } = client(json(auditTrail));
		const events = await matching.auditTrail(new Date('2015-01-01T00:00:00Z'), 2);

		expect(requests[0]?.url).toBe(`${AUDIT_TRAIL}?since=2015-01-01T00%3A00%3A00.000Z&limit=2`);
		expect(events).toHaveLength(3);
		expect(events[2]).toMatchObject({ eventType: 'Unmatched', matchDate: null });
		expect(events[0]).toEqual({
			company,
			eventId: 'bb50dcff-20da-cb05-8c15-3f72e4780c15',
			eventType: 'Matched',
			logTimestamp: '2025-07-02T10:48:25.7211876Z',
			eventTimestamp: '2025-07-02T10:48:25.5795372Z',
			userCode: 'HXPEQ',
			matchId: '395cd584-d84e-2a8c-87bf-1f28eccb6d64',
			matchLevel: 1,
			dimensionCode: '92082',
			matchNumber: 799,
			matchDate: '2026-07-20',
			lines: [
				{
					dayBook: 'OFCEXWS',
					number: 640335678,
					lineId: 3,
					matchedAmount: '-4378.50',
					matchedAmountTransactionCurrency: '-4378.50',
					matchedAmountReportingCurrency: '0.00',
				},
				{
					dayBook: 'VSFVBGQT',
					number: 820682246,
					lineId: 2,
					matchedAmount: '1846.10',
					matchedAmountTransactionCurrency: '1846.10',
					matchedAmountReportingCurrency: '0.00',
				},
			],
		});
	});

	it('pages through the audit trail without repeating events', async () => {
		// Two events per second, so the last two events of the page share their timestamp.
		const start = Date.parse('2026-08-03T10:00:00.5Z');
		const timestamp = (index: number): string => new Date(start + Math.floor(index / 2) * 1000).toISOString();
		const first = Array.from({ length: 200 }, (_, index) => event(index, timestamp(index)));
		// `since` is inclusive: the next page repeats the events at the last timestamp (198 and 199).
		const last = timestamp(199);
		const second = [event(198, last), event(199, last), event(200, '2026-08-03T10:02:00Z')];
		const { matching, requests } = client(json({ items: first }), json({ items: second }));
		const events: MatchingAuditTrailEvent[] = [];

		for await (const item of matching.auditTrailSince('2026-08-01T00:00:00Z')) {
			events.push(item);
		}

		expect(events).toHaveLength(201);
		expect(events[200]?.matchNumber).toBe(200);
		expect(requests).toHaveLength(2);
		expect(requests[1]?.url).toContain(`since=${encodeURIComponent(last)}&limit=200`);
	});

	it('stops at a short page', async () => {
		const { matching, requests } = client(json({ items: [] }));
		const events: MatchingAuditTrailEvent[] = [];

		for await (const item of matching.auditTrailSince(new Date('2026-08-01T00:00:00Z'))) {
			events.push(item);
		}

		expect(events).toEqual([]);
		expect(requests).toHaveLength(1);
	});

	it('refuses an invalid limit or moment', async () => {
		const { matching, requests } = client();

		await expect(matching.auditTrail(new Date(), 201)).rejects.toThrow(RangeError);
		await expect(matching.auditTrail(new Date(), 0)).rejects.toThrow(RangeError);
		await expect(matching.auditTrail('2026-08-01T00:00:00')).rejects.toThrow('with Z or an offset');
		await expect(matching.auditTrail(new Date(Number.NaN))).rejects.toThrow('Since is not a valid moment.');
		expect(requests).toEqual([]);
	});

	it('refuses an invalid match date', async () => {
		const { matching } = client(
			json({ items: [{ ...event(1, '2026-08-03T10:00:00Z'), matchDate: { year: 2026, month: 2, day: 30 } }] }),
		);

		await expect(matching.auditTrail(new Date())).rejects.toThrow(UnexpectedResponseError);
	});
});

function event(number: number, logTimestamp: string): Record<string, unknown> {
	return {
		logTimestamp,
		eventTimestamp: logTimestamp,
		companyId: COMPANY_ID,
		userCode: 'JDOE',
		eventId: `0f8fad5b-d9cb-469f-a165-${String(number).padStart(12, '0')}`,
		eventType: 'Matched',
		matchId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
		matchLevel: 1,
		dimensionCode: '1000',
		matchNumber: number,
		matchDate: { year: 2026, month: 8, day: 3 },
		transactionLines: [],
	};
}

function fail(): never {
	throw new Error('Unexpected undefined.');
}
