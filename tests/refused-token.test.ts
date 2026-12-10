import faultTokenInvalid from '@solvebeam/twinfield-fixtures/soap/fault-guidelines-detail.xml?raw';
import listOffices from '@solvebeam/twinfield-fixtures/soap/processxml-list-offices.xml?raw';
import { describe, expect, it } from 'vitest';
import {
	AccessDeniedError,
	type AccessTokenProvider,
	ClassicServiceFaultError,
	type Session,
	Twinfield,
} from '../src/index.js';
import { jsonResponse, mockFetch, organisation, xmlResponse } from './helpers.js';

/** Hands out `token-1`, and `token-2` after `invalidate()`. */
class RotatingTokens implements AccessTokenProvider {
	invalidated: string[] = [];
	#current = 1;

	async getSession(): Promise<Session> {
		return {
			accessToken: `token-${this.#current}`,
			expiresAt: Date.now() + 3_600_000,
			clusterUrl: 'https://example.twinfield.com',
			userCode: 'JDOE',
			organisation,
		};
	}

	invalidate(session: Session): void {
		this.invalidated.push(session.accessToken);
		this.#current += 1;
	}
}

function client(tokens: AccessTokenProvider, ...responses: Response[]) {
	const { fetch, requests } = mockFetch(...responses);

	return { twinfield: new Twinfield({ tokens, fetch }), requests };
}

function unauthorized(status = 401): Response {
	return new Response('', { status, headers: { 'WWW-Authenticate': 'Bearer error="invalid_token"' } });
}

const accessTokenOf = (body: string | undefined) => /<AccessToken>(.*?)<\/AccessToken>/.exec(body ?? '')?.[1];

describe('a refused access token', () => {
	it('is invalidated, and the SOAP request is sent once more with a new token', async () => {
		const tokens = new RotatingTokens();
		const { twinfield, requests } = client(tokens, unauthorized(), xmlResponse(listOffices));

		await twinfield.processXml('<list><type>offices</type></list>');

		expect(tokens.invalidated).toEqual(['token-1']);
		expect(requests.map((request) => accessTokenOf(request.body))).toEqual(['token-1', 'token-2']);
	});

	it('is invalidated on fault 354 TokenInvalid', async () => {
		const tokens = new RotatingTokens();
		const { twinfield, requests } = client(
			tokens,
			xmlResponse(faultTokenInvalid, { status: 500 }),
			xmlResponse(listOffices),
		);

		await twinfield.processXml('<list><type>offices</type></list>');

		expect(requests).toHaveLength(2);
		expect(accessTokenOf(requests[1]?.body)).toBe('token-2');
	});

	it('is invalidated for a REST request', async () => {
		const tokens = new RotatingTokens();
		const { twinfield, requests } = client(tokens, unauthorized(), jsonResponse({ ok: true }));

		await twinfield.rest('GET', '/organisations/{organisationId}/users');

		expect(requests.map((request) => request.headers.get('Authorization'))).toEqual([
			'Bearer token-1',
			'Bearer token-2',
		]);
	});

	it('is tried once more only', async () => {
		const tokens = new RotatingTokens();
		const { twinfield, requests } = client(tokens, unauthorized(), unauthorized());

		await expect(twinfield.processXml('<list><type>offices</type></list>')).rejects.toBeInstanceOf(AccessDeniedError);
		expect(requests).toHaveLength(2);
	});

	it('is not tried again for 403, without invalidate(), or when the provider has no other token', async () => {
		const forbidden = new RotatingTokens();
		const denied = client(forbidden, unauthorized(403));

		await expect(denied.twinfield.processXml('<list/>')).rejects.toBeInstanceOf(AccessDeniedError);
		expect(forbidden.invalidated).toEqual([]);

		const fixed = { getSession: () => new RotatingTokens().getSession() };
		const withoutInvalidate = client(fixed, xmlResponse(faultTokenInvalid, { status: 500 }));

		await expect(withoutInvalidate.twinfield.processXml('<list/>')).rejects.toBeInstanceOf(ClassicServiceFaultError);
		expect(withoutInvalidate.requests).toHaveLength(1);

		const same = { getSession: () => new RotatingTokens().getSession(), invalidate: () => undefined };
		const sameToken = client(same, unauthorized());

		await expect(sameToken.twinfield.processXml('<list/>')).rejects.toBeInstanceOf(AccessDeniedError);
		expect(sameToken.requests).toHaveLength(1);
	});
});
