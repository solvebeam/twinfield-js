import { describe, expect, it } from 'vitest';
import {
	AccessDeniedError,
	CompanyError,
	JsonReader,
	jsonNumber,
	NotFoundError,
	RateLimitExceededError,
	RestError,
	RestSearch,
	Twinfield,
	toGuid,
	UnexpectedResponseError,
	ValidationError,
	VersionConflictError,
} from '../../src/index.js';
import { encodeJsonBody } from '../../src/rest/json-body.js';
import { jsonResponse, mockFetch, organisation, staticTokens } from '../helpers.js';

const COMPANY_ID = 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9';
const BASE = `https://example.twinfield.com/Api/organisations/${organisation.id}/companies/${COMPANY_ID}`;

function client(...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);
	const twinfield = new Twinfield({ tokens: staticTokens(), fetch });

	return { twinfield, company: twinfield.company('1000', COMPANY_ID), requests };
}

function textResponse(status: number, body: string, statusText = ''): Response {
	return new Response(body, { status, statusText });
}

describe('twinfield.rest', () => {
	it('fills in the GUIDs, the query string and the headers', async () => {
		const { company, requests } = client(jsonResponse({ ok: true }), jsonResponse({}));

		const response = await company.rest('GET', '/organisations/{organisationId}/companies/{companyId}/x', {
			query: { searchPattern: 'a b*', asc: true, ids: ['1', '2'], none: undefined, empty: null, limit: 5 },
		});
		await company.rest('POST', '/organisations/{organisationId}/y', { body: { amount: jsonNumber('1.50') } });

		expect(response.status).toBe(200);
		expect(response.json().bool('ok')).toBe(true);
		expect(requests[0]?.url).toBe(`${BASE}/x?searchPattern=a%20b*&asc=true&ids=1&ids=2&limit=5`);
		expect(requests[0]?.headers.get('Authorization')).toBe('Bearer token-123');
		expect(requests[0]?.headers.get('Accept')).toBe('application/json');
		expect(requests[0]?.headers.get('Content-Type')).toBeNull();
		expect(requests[1]?.url).toBe(`https://example.twinfield.com/Api/organisations/${organisation.id}/y`);
		expect(requests[1]?.headers.get('Content-Type')).toBe('application/json');
		expect(requests[1]?.body).toBe('{"amount":1.50}');
	});

	it('refuses an unknown placeholder before sending', async () => {
		const { company, requests } = client();

		await expect(company.rest('GET', '/organisations/{organisationId}/{other}')).rejects.toThrow(
			'Path /organisations/{organisationId}/{other} has an unknown placeholder {other}.',
		);
		expect(requests).toHaveLength(0);
	});

	it('turns refusals into typed errors with the reason', async () => {
		const send = async (response: Response): Promise<unknown> =>
			client(response)
				.company.rest('GET', '/organisations/{organisationId}/companies/{companyId}/budgeting/budgets')
				.catch((error: unknown) => error);

		const notFound = await send(textResponse(404, '"Requested resource was not found"', 'Not Found'));
		expect(notFound).toBeInstanceOf(NotFoundError);
		expect((notFound as Error).message).toBe(
			'Twinfield refused GET /budgeting/budgets (HTTP 404 Not Found): Requested resource was not found',
		);
		expect(notFound).toMatchObject({ status: 404, body: '"Requested resource was not found"' });

		const invalid = await send(textResponse(400, '{"orderBy": "The value \'x\' is not valid.", "message": "Bad"}'));
		expect(invalid).toBeInstanceOf(ValidationError);
		expect((invalid as Error).message).toBe(
			"Twinfield refused GET /budgeting/budgets (HTTP 400): orderBy: The value 'x' is not valid. Bad",
		);
		expect(await send(textResponse(422, '{"errors": [{"detail": "Code in use"}]}'))).toMatchObject({
			name: 'ValidationError',
			message: expect.stringContaining('Code in use') as unknown,
		});
		expect(await send(textResponse(412, ''))).toBeInstanceOf(VersionConflictError);

		const server = await send(textResponse(500, '<html><body><h1>Server   error</h1></body></html>'));
		expect(server).toBeInstanceOf(RestError);
		expect(server).not.toBeInstanceOf(NotFoundError);
		expect((server as Error).message).toBe('Twinfield refused GET /budgeting/budgets (HTTP 500): Server error');
		expect(((await send(textResponse(409, '{"a": 1}'))) as Error).message).toContain('(HTTP 409): {"a": 1}');
		expect(((await send(textResponse(409, 'x'.repeat(400)))) as Error).message).toContain('…');

		const denied = await send(textResponse(403, ''));
		expect(denied).toBeInstanceOf(AccessDeniedError);
		expect((denied as Error).message).toContain('GET /budgeting/budgets: request the scope of the operation');

		const limited = await send(
			new Response('Concurrency limit exceeded', { status: 429, headers: { 'Retry-After': '3' } }),
		);
		expect(limited).toBeInstanceOf(RateLimitExceededError);
		expect(limited).toMatchObject({ retryAfterSeconds: 3, concurrencyLimitExceeded: true });
	});

	it('records the rate limit, also of a refused request', async () => {
		const { company } = client(
			new Response('', { status: 404, headers: { 'X-RateLimit-Remaining': '7', 'X-RateLimit-Credited': '1' } }),
		);

		await expect(company.rest('GET', '/x')).rejects.toThrow(NotFoundError);
		expect(company.lastRateLimit).toMatchObject({ remaining: 7, credited: 1 });
	});

	it('needs a company for {companyId}', async () => {
		const { twinfield } = client();

		await expect(twinfield.rest('GET', '/organisations/{organisationId}/companies/{companyId}')).rejects.toThrow(
			CompanyError,
		);
	});
});

describe('JsonReader', () => {
	const json = new JsonReader({
		text: 'a',
		empty: '',
		guid: 'FFE2C8B3-E7F0-4793-A059-FFBFE3C154A9',
		none: '00000000-0000-0000-0000-000000000000',
		int: 3,
		big: 2 ** 60,
		decimal: 121.1,
		floatNoise: 0.1 + 0.2,
		sixteenDigits: 1234567890123456,
		negativeZero: -0,
		exponent: 1e21,
		amount: 12.5,
		tooPrecise: 1.234,
		bool: true,
		dateTime: '2026-03-15T10:12:45.123',
		dateOnly: '2026-03-15',
		utc: '2026-03-15T10:12:45Z',
		invalidDate: '2026-02-30T00:00:00',
		status: 'active',
		object: { inner: 1 },
		list: [{ id: 1 }, { id: 2 }],
		badList: [1],
		strings: ['a', 'b'],
		map: { 'nl-NL': 'Fiets' },
		nothing: null,
	});

	it('reads values strictly', () => {
		expect(json.string('text')).toBe('a');
		expect(() => json.string('empty')).toThrow('empty is "", expected a non-empty string.');
		expect(json.nullableString('empty')).toBeNull();
		expect(json.nullableString('missing')).toBeNull();
		expect(() => json.nullableString('int')).toThrow('int is 3, expected a string.');
		expect(json.uuid('guid')).toBe('ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9');
		expect(json.nullableUuid('none')).toBeNull();
		expect(json.nullableUuid('missing')).toBeNull();
		expect(() => json.uuid('text')).toThrow('expected a GUID');
		expect(json.int('int')).toBe(3);
		expect(() => json.int('big')).toThrow('expected a whole number');
		expect(json.nullableInt('nothing')).toBeNull();
		expect(json.decimal('decimal')).toBe('121.1');
		expect(json.decimal('negativeZero')).toBe('0');
		expect(json.decimal('floatNoise')).toBe('0.3');
		expect(json.amount('floatNoise')).toBe('0.30');
		expect(json.decimal('sixteenDigits')).toBe('1234567890123456');
		expect(() => json.decimal('exponent')).toThrow('expected a number without exponent');
		expect(() => json.decimal('text')).toThrow('expected a number');
		expect(json.nullableDecimal('missing')).toBeNull();
		expect(json.amount('amount')).toBe('12.50');
		expect(json.amount('int')).toBe('3.00');
		expect(() => json.amount('tooPrecise')).toThrow('expected an amount with at most 2 decimals');
		expect(json.nullableAmount('missing')).toBeNull();
		expect(json.bool('bool')).toBe(true);
		expect(json.nullableBool('missing')).toBeNull();
		expect(() => json.bool('text')).toThrow('expected true or false');
	});

	it('reads dates', () => {
		expect(json.dateTime('dateTime')).toBe('2026-03-15T10:12:45.123');
		expect(json.timestamp('dateTime')).toBe('2026-03-15T10:12:45.123Z');
		expect(json.timestamp('utc')).toBe('2026-03-15T10:12:45Z');
		expect(json.timestamp('dateOnly')).toBe('2026-03-15T00:00:00Z');
		expect(json.date('dateTime')).toBe('2026-03-15');
		expect(() => json.dateTime('invalidDate')).toThrow('expected a date and time');
		expect(json.nullableDateTime('missing')).toBeNull();
		expect(json.nullableTimestamp('missing')).toBeNull();
		expect(json.nullableDate('missing')).toBeNull();
	});

	it('reads enums, objects and lists', () => {
		expect(json.enum('status', ['active', 'hidden'])).toBe('active');
		expect(() => json.enum('text', ['active', 'hidden'])).toThrow('expected one of active, hidden');
		expect(json.nullableEnum('missing', ['x'])).toBeNull();
		expect(json.object('object').int('inner')).toBe(1);
		expect(() => json.object('list')).toThrow('expected an object');
		expect(json.nullableObject('missing')).toBeNull();
		expect(json.list('list').map((item) => [item.path, item.int('id')])).toEqual([
			['list[0]', 1],
			['list[1]', 2],
		]);
		expect(() => json.list('badList')).toThrow('badList[0] is not a JSON object.');
		expect(() => json.list('text')).toThrow('expected an array');
		expect(json.list('missing')).toEqual([]);
		expect(json.object('object').has('inner')).toBe(true);
		expect(() => json.object('object').string('inner')).toThrow('object/inner is 1');
		expect(json.strings('strings')).toEqual(['a', 'b']);
		expect(json.strings('missing')).toEqual([]);
		expect(() => json.strings('list')).toThrow('expected an array of strings');
		expect(json.stringMap('map')).toEqual({ 'nl-NL': 'Fiets' });
		expect(json.stringMap('missing')).toEqual({});
		expect(() => json.stringMap('object')).toThrow('expected an object with strings');
		expect(() => json.string('missing')).toThrow('missing is missing.');
		expect(() => json.string('nothing')).toThrow('nothing is null.');
	});

	it('parses bodies', () => {
		expect(JsonReader.parse('{"a": 1}').toJSON()).toEqual({ a: 1 });
		expect(() => JsonReader.parse('[1]')).toThrow(new UnexpectedResponseError('The response is not a JSON object.'));
		expect(() => JsonReader.parse('{')).toThrow('The response is not valid JSON');
		expect(JsonReader.parseList('[{"a": 1}]')[0]?.path).toBe('[0]');
		expect(() => JsonReader.parseList('{}')).toThrow('The response is not a JSON array.');
	});
});

describe('JSON bodies', () => {
	it('writes exact numbers and refuses floats', () => {
		expect(encodeJsonBody({ a: jsonNumber('1000.10'), b: [jsonNumber('-0.5'), 3], c: undefined, d: null })).toBe(
			'{"a":1000.10,"b":[-0.5,3],"d":null}',
		);
		expect(() => encodeJsonBody({ price: 1.5 })).toThrow('Request body value price is 1.5');
		expect(() => jsonNumber('1e3')).toThrow('"1e3" is not a number');
		expect(() => jsonNumber('.5')).toThrow(TypeError);
	});

	it('checks GUIDs', () => {
		expect(toGuid('FFE2C8B3-E7F0-4793-A059-FFBFE3C154A9')).toBe(COMPANY_ID);
		expect(() => toGuid('1000', 'Budget ID')).toThrow('Budget ID "1000" is not a GUID');
	});
});

describe('RestSearch', () => {
	const page = (items: number[], filteredTotal: number) =>
		jsonResponse({ items: items.map((id) => ({ id })), total: 99, filteredTotal });

	it('pages through all items with offset and limit', async () => {
		const { company, requests } = client(page([1, 2], 5), page([3, 4], 5), page([5], 5));
		const search = new RestSearch(company, '/x', (item) => item.int('id'));

		expect(await search.limit(2).toArray()).toEqual([1, 2, 3, 4, 5]);
		expect(requests.map((request) => new URL(request.url).search)).toEqual([
			'?limit=2',
			'?limit=2&offset=2',
			'?limit=2&offset=4',
		]);
	});

	it('gives a page and iterates with for await', async () => {
		const { company, requests } = client(page([3], 3), page([1], 1));
		const search = new RestSearch(company, '/x', (item, reference) => `${reference.code}:${item.int('id')}`);

		expect(await search.offset(2).get()).toEqual({
			items: ['1000:3'],
			total: 99,
			filteredTotal: 3,
			offset: 2,
			hasMore: false,
		});

		const all: string[] = [];

		for await (const item of search) {
			all.push(item);
		}

		expect(all).toEqual(['1000:1']);
		expect(new URL(requests[1]?.url ?? '').search).toBe('?limit=250');
		expect(() => search.limit(0)).toThrow('Limit must be a whole number of 1 or more, 0 given.');
		expect(() => search.offset(-1)).toThrow('Offset must be a whole number of 0 or more, -1 given.');
	});
});
