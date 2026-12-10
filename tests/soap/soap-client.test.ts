import faultGuidelines from '@solvebeam/twinfield-fixtures/soap/fault-guidelines-detail.xml?raw';
import faultSoap11 from '@solvebeam/twinfield-fixtures/soap/fault-soap11.xml?raw';
import faultSoap12 from '@solvebeam/twinfield-fixtures/soap/fault-soap12.xml?raw';
import officeFaultNoCompany from '@solvebeam/twinfield-fixtures/soap/office-fault-no-company.xml?raw';
import periodFault from '@solvebeam/twinfield-fixtures/soap/period-fault-year-not-found.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	AccessDeniedError,
	ClassicServiceFaultError,
	CommandQueryFaultError,
	ErrorCode,
	element,
	RateLimitExceededError,
	SoapFaultError,
	UnexpectedResponseError,
} from '../../src/index.js';
import { buildEnvelope } from '../../src/soap/envelope.js';
import { SoapClient } from '../../src/soap/soap-client.js';
import { mockFetch, xmlResponse } from '../helpers.js';

const call = {
	url: 'https://example.twinfield.com/webservices/finder.asmx',
	action: 'http://www.twinfield.com/Search',
	body: element('Search', element('type', 'OFF')),
	header: { accessToken: 'token-123' },
};

async function sendExpectingError(response: Response): Promise<unknown> {
	const { fetch } = mockFetch(response);

	return new SoapClient({ fetch }).send(call).then(
		() => expect.fail('Expected an error'),
		(error: unknown) => error,
	);
}

describe('buildEnvelope', () => {
	it('builds an unprefixed Twinfield body in the default namespace', () => {
		expect(buildEnvelope(element('Search', element('pattern', 'A & <B>')), { accessToken: 'abc' })).toBe(
			'<?xml version="1.0" encoding="UTF-8"?>' +
				'<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns="http://www.twinfield.com/">' +
				'<soap:Header><Header><AccessToken>abc</AccessToken></Header></soap:Header>' +
				'<soap:Body><Search><pattern>A &amp; &lt;B&gt;</pattern></Search></soap:Body>' +
				'</soap:Envelope>',
		);
	});

	it('adds the company code to the header when set', () => {
		expect(buildEnvelope(element('X'), { accessToken: 'abc', companyCode: '1000' })).toContain(
			'<Header><AccessToken>abc</AccessToken><CompanyCode>1000</CompanyCode></Header>',
		);
	});
});

describe('SoapClient', () => {
	it('posts the envelope with SOAPAction and returns the payload', async () => {
		const { fetch, requests } = mockFetch(
			xmlResponse(
				'<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><SearchResponse xmlns="http://www.twinfield.com/"><data><TotalRows>0</TotalRows></data></SearchResponse></soap:Body></soap:Envelope>',
			),
		);

		const payload = await new SoapClient({ fetch }).send(call);

		expect(payload).toMatchObject({ name: 'SearchResponse', value: { data: { TotalRows: '0' } } });
		expect(payload.xml).toContain('<SearchResponse xmlns="http://www.twinfield.com/">');
		expect(requests[0]?.method).toBe('POST');
		expect(requests[0]?.url).toBe(call.url);
		expect(requests[0]?.headers.get('SOAPAction')).toBe('http://www.twinfield.com/Search');
		expect(requests[0]?.headers.get('Content-Type')).toBe('text/xml; charset=utf-8');
		expect(requests[0]?.body).toContain('<AccessToken>token-123</AccessToken>');
		expect(requests[0]?.body).not.toContain('CompanyCode');
	});

	it('reports rate-limit headers', async () => {
		const { fetch } = mockFetch(
			xmlResponse(
				'<Envelope xmlns="http://schemas.xmlsoap.org/soap/envelope/"><Body><SearchResponse/></Body></Envelope>',
				{ headers: { 'X-RateLimit-Limit': '100', 'X-RateLimit-Remaining': '99', 'X-RateLimit-Credited': '1' } },
			),
		);
		const seen: unknown[] = [];

		await new SoapClient({ fetch, onRateLimit: (rateLimit) => seen.push(rateLimit) }).send(call);

		expect(seen).toEqual([
			{ limit: 100, remaining: 99, clientIdLimit: undefined, clientIdRemaining: undefined, credited: 1 },
		]);
	});

	it('throws a SoapFaultError for a SOAP 1.1 fault without detail', async () => {
		const error = await sendExpectingError(xmlResponse(faultSoap11, { status: 500 }));

		expect(error).toBeInstanceOf(SoapFaultError);
		expect(error).not.toBeInstanceOf(ClassicServiceFaultError);
		expect(error).toMatchObject({
			message: 'soap:Client: Access denied. Token invalid.',
			faultCode: 'soap:Client',
			faultString: 'Access denied. Token invalid.',
		});
	});

	it('reads SOAP 1.2 faults', async () => {
		const error = await sendExpectingError(xmlResponse(faultSoap12, { status: 500 }));

		expect(error).toMatchObject({
			message: 'soap:Sender: Company code is invalid.',
			faultCode: 'soap:Sender',
			faultString: 'Company code is invalid.',
		});
	});

	it('throws a ClassicServiceFaultError for a fault with code and message', async () => {
		const error = await sendExpectingError(xmlResponse(faultGuidelines, { status: 500 }));

		expect(error).toBeInstanceOf(ClassicServiceFaultError);
		expect(error).toMatchObject({
			message: 'soap:Client: Access denied. Token invalid. (code 354, source Search)',
			errorCode: ErrorCode.TokenInvalid,
			errorMessage: 'Access denied. Token invalid.',
			source: 'Search',
		});
	});

	it('reads the 359 fault of a request without company', async () => {
		const error = await sendExpectingError(xmlResponse(officeFaultNoCompany, { status: 500 }));

		expect(error).toMatchObject({ errorCode: ErrorCode.CompanyIdMissing, source: 'ProcessXmlString' });
	});

	it('throws a CommandQueryFaultError for a typed fault', async () => {
		const error = await sendExpectingError(xmlResponse(periodFault, { status: 500 }));

		expect(error).toBeInstanceOf(CommandQueryFaultError);
		expect(error).toMatchObject({
			message: 's:Client: Year 1901 bestaat niet. (PeriodServiceFault, code YearNotFound)',
			type: 'PeriodServiceFault',
			errorCode: 'YearNotFound',
			errorMessage: 'Year 1901 bestaat niet.',
		});
	});

	it('throws an AccessDeniedError for 401 without SOAP body', async () => {
		const error = await sendExpectingError(
			new Response('', {
				status: 401,
				statusText: 'Unauthorized',
				headers: { 'WWW-Authenticate': 'Bearer error="invalid_token"' },
			}),
		);

		expect(error).toBeInstanceOf(AccessDeniedError);
		expect(error).toMatchObject({
			message: 'Twinfield denied access (HTTP 401 Unauthorized). Bearer error="invalid_token"',
			status: 401,
			wwwAuthenticate: 'Bearer error="invalid_token"',
		});
	});

	it('throws a RateLimitExceededError for 429', async () => {
		const error = await sendExpectingError(
			new Response('Too many requests', {
				status: 429,
				headers: { 'Retry-After': '30', 'X-RateLimit-Remaining': '0' },
			}),
		);

		expect(error).toBeInstanceOf(RateLimitExceededError);
		expect(error).toMatchObject({
			message: 'Twinfield rate limit exceeded (HTTP 429). Retry after 30 seconds.',
			retryAfterSeconds: 30,
			concurrencyLimitExceeded: false,
			rateLimit: { remaining: 0 },
		});
	});

	it('recognises the concurrency limit', async () => {
		const error = await sendExpectingError(new Response('Concurrency limit exceeded.', { status: 429 }));

		expect(error).toMatchObject({ concurrencyLimitExceeded: true, retryAfterSeconds: undefined });
	});

	it('throws an UnexpectedResponseError for an HTTP error with a SOAP body but without fault', async () => {
		const error = await sendExpectingError(
			xmlResponse(
				'<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><SearchResponse/></soap:Body></soap:Envelope>',
				{ status: 500, statusText: 'Internal Server Error' },
			),
		);

		expect(error).toBeInstanceOf(UnexpectedResponseError);
		expect((error as Error).message).toBe('Twinfield answered HTTP 500 Internal Server Error without SOAP fault.');
	});

	it('throws an UnexpectedResponseError for a non-XML response', async () => {
		const error = await sendExpectingError(
			new Response('<html><body>Oops</body>', { status: 500, statusText: 'Internal Server Error' }),
		);

		expect(error).toBeInstanceOf(UnexpectedResponseError);
		expect((error as Error).message).toBe('Expected SOAP XML response, received HTTP 500 Internal Server Error.');
	});
});
