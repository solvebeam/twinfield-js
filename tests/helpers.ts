import { vi } from 'vitest';
import { StaticAccessTokenProvider } from '../src/index.js';

export interface RecordedRequest {
	url: string;
	method: string;
	headers: Headers;
	body: string;
	redirect: RequestRedirect;
}

/** A `fetch` double that answers with the given responses in order and records the requests. */
export function mockFetch(...responses: Response[]) {
	const requests: RecordedRequest[] = [];
	const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const request = new Request(input, init);
		requests.push({
			url: request.url,
			method: request.method,
			headers: request.headers,
			body: await request.text(),
			redirect: request.redirect,
		});
		const response = responses.shift();
		if (response === undefined) {
			throw new Error(`Unexpected request: ${request.method} ${request.url}`);
		}
		return response;
	});

	return { fetch: fetch as typeof globalThis.fetch, requests };
}

export function xmlResponse(xml: string, init: ResponseInit = {}): Response {
	return new Response(xml, {
		status: 200,
		...init,
		headers: { 'Content-Type': 'text/xml; charset=utf-8', ...init.headers },
	});
}

export function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
	return new Response(JSON.stringify(body), {
		status: 200,
		...init,
		headers: { 'Content-Type': 'application/json', ...init.headers },
	});
}

export const organisation = { id: '0b6a5f6e-1111-2222-3333-444455556666', code: 'EXAMPLE' };

export function staticTokens(): StaticAccessTokenProvider {
	return new StaticAccessTokenProvider({
		accessToken: 'token-123',
		expiresAt: Date.now() + 3_600_000,
		clusterUrl: 'https://example.twinfield.com/',
		userCode: 'JDOE',
		organisation,
	});
}

/** The ProcessXml request in a recorded SOAP body, unescaped once. */
export function processXmlRequest(body: string | undefined): string {
	return (/<xmlRequest>(.*)<\/xmlRequest>/.exec(body ?? '')?.[1] ?? '')
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&quot;', '"')
		.replaceAll('&amp;', '&');
}
