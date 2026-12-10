import { describe, expect, it } from 'vitest';
import {
	connectEndpoints,
	idTokenClaims,
	OAuthClient,
	OAuthError,
	TWINFIELD_ENDPOINTS,
	UnexpectedResponseError,
} from '../../src/index.js';
import { jsonResponse, mockFetch } from '../helpers.js';

const options = { clientId: 'client', clientSecret: 'secret', redirectUri: 'https://app.example/callback' };

const USER_INFO = {
	sub: '5b3a8c4e-1111-2222-3333-444455556666',
	'twf.organisationUserCode': 'JDOE',
	'twf.organisationId': '0b6a5f6e-1111-2222-3333-444455556666',
	'twf.organisationCode': 'EXAMPLE',
};

/** An unsigned JWT with these claims, base64url without padding. */
function jwt(claims: Record<string, unknown>): string {
	const part = (value: unknown) =>
		btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
			.replaceAll('+', '-')
			.replaceAll('/', '_')
			.replace(/=+$/, '');

	return `${part({ alg: 'RS256' })}.${part(claims)}.c2lnbmF0dXJl`;
}

function tokenResponse(idToken?: string): Response {
	return jsonResponse({ access_token: 'access-token-1', expires_in: 3600, id_token: idToken });
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
	try {
		await promise;
	} catch (error) {
		return error;
	}

	throw new Error('Expected an error.');
}

describe('OAuthClient.userInfo', () => {
	it('asks Twinfield who the user of the token is', async () => {
		const { fetch, requests } = mockFetch(jsonResponse(USER_INFO));

		const info = await new OAuthClient({ ...options, fetch }).userInfo('access-token-1');

		expect(requests[0]?.url).toBe('https://login.twinfield.com/auth/authentication/connect/userinfo');
		expect(requests[0]?.headers.get('Authorization')).toBe('Bearer access-token-1');
		expect(info).toEqual({
			subject: USER_INFO.sub,
			userCode: 'JDOE',
			organisationId: '0b6a5f6e-1111-2222-3333-444455556666',
			claims: USER_INFO,
		});
	});

	it("uses Twinfield's endpoint also through twinfield-connect", async () => {
		const { fetch, requests } = mockFetch(jsonResponse(USER_INFO));

		await OAuthClient.connect({ ...options, fetch }).userInfo('access-token-1');

		expect(requests[0]?.url).toBe(TWINFIELD_ENDPOINTS.userInfo);
		expect(connectEndpoints().userInfo).toBe(TWINFIELD_ENDPOINTS.userInfo);
	});

	it('refuses an empty token before sending', async () => {
		const { fetch, requests } = mockFetch();

		const error = await caught(new OAuthClient({ ...options, fetch }).userInfo(''));

		expect(error).toBeInstanceOf(OAuthError);
		expect((error as OAuthError).error).toBe('token_missing');
		expect(requests).toHaveLength(0);
	});

	it('throws when Twinfield refuses the token', async () => {
		const { fetch } = mockFetch(jsonResponse({ error: 'invalid_token' }, { status: 401 }));

		const error = await caught(new OAuthClient({ ...options, fetch }).userInfo('expired'));

		expect((error as OAuthError).error).toBe('invalid_token');
		expect((error as OAuthError).status).toBe(401);
	});

	it.each([
		['sub', { ...USER_INFO, sub: undefined }],
		['twf.organisationUserCode', { ...USER_INFO, 'twf.organisationUserCode': '' }],
		['twf.organisationId', { ...USER_INFO, 'twf.organisationId': 42 }],
	])('throws without a %s claim', async (name, body) => {
		const { fetch } = mockFetch(jsonResponse(body));

		await expect(new OAuthClient({ ...options, fetch }).userInfo('access-token-1')).rejects.toThrow(
			new UnexpectedResponseError(
				`The user info has no ${name} claim: request the scopes twf.organisationUser and twf.organisation at login.`,
			),
		);
	});

	it('throws for a response that is not an object', async () => {
		const { fetch } = mockFetch(jsonResponse(['JDOE']));

		await expect(new OAuthClient({ ...options, fetch }).userInfo('access-token-1')).rejects.toThrow(
			new UnexpectedResponseError('The user info response is not a JSON object.'),
		);
	});
});

describe('OAuthClient.exchangeCode with a nonce', () => {
	it('accepts an ID token with the nonce of the authorization request', async () => {
		const { fetch } = mockFetch(tokenResponse(jwt({ sub: 'user', nonce: 'nonce-1' })));

		const tokens = await new OAuthClient({ ...options, fetch }).exchangeCode('code', { nonce: 'nonce-1' });

		expect(tokens.accessToken).toBe('access-token-1');
	});

	it.each([
		['another nonce', jwt({ nonce: 'nonce-2' }), 'The nonce of the ID token is not the nonce'],
		['no nonce', jwt({ sub: 'user' }), 'The nonce of the ID token is not the nonce'],
		['no ID token', undefined, 'The token response has no ID token'],
		['an ID token that is not a JWT', 'not-a-jwt', 'The ID token is not a JWT'],
	])('refuses %s', async (_, idToken, message) => {
		const { fetch } = mockFetch(tokenResponse(idToken));

		const error = await caught(new OAuthClient({ ...options, fetch }).exchangeCode('code', { nonce: 'nonce-1' }));

		expect(error).toBeInstanceOf(OAuthError);
		expect((error as OAuthError).error).toBe('invalid_id_token');
		expect((error as OAuthError).message).toContain(message);
	});

	it('does not check without a nonce', async () => {
		const { fetch } = mockFetch(tokenResponse('not-a-jwt'));

		const tokens = await new OAuthClient({ ...options, fetch }).exchangeCode('code');

		expect(tokens.idToken).toBe('not-a-jwt');
	});
});

describe('idTokenClaims', () => {
	it('reads the claims, also with UTF-8 and base64url characters', () => {
		const claims = { sub: 'user', name: 'Jöhn Dœ ✓', nonce: '>>>???' };

		expect(idTokenClaims(jwt(claims))).toEqual(claims);
	});

	it.each([
		['no payload', 'header'],
		['a payload that is not base64url', 'header.pay load.signature'],
		['a payload that is not JSON', `header.${btoa('nonsense')}.signature`],
		['a payload that is not an object', `header.${btoa('[1]')}.signature`],
	])('refuses %s', (_, token) => {
		expect(() => idTokenClaims(token)).toThrow(OAuthError);
	});
});
