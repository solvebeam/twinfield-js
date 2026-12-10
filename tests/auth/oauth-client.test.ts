import { describe, expect, it } from 'vitest';
import { codeChallenge } from '../../src/auth/pkce.js';
import { IDENTITY_SCOPES, OAuthClient, OAuthError, UnexpectedResponseError } from '../../src/index.js';
import validation from '../fixtures/oauth/access-token-validation.json';
import token from '../fixtures/oauth/token.json';
import tokenWithoutRefreshToken from '../fixtures/oauth/token-without-refresh-token.json';
import { jsonResponse, mockFetch } from '../helpers.js';

const options = { clientId: 'client', clientSecret: 'secret', redirectUri: 'https://app.example/callback' };

describe('OAuthClient', () => {
	it('builds the Twinfield authorization URL', async () => {
		const oauth = new OAuthClient(options);

		const request = await oauth.createAuthorizationUrl({ state: 'state-1', nonce: 'nonce-1' });
		const url = new URL(request.url);

		expect(`${url.origin}${url.pathname}`).toBe('https://login.twinfield.com/auth/authentication/connect/authorize');
		expect(Object.fromEntries(url.searchParams)).toEqual({
			client_id: 'client',
			redirect_uri: 'https://app.example/callback',
			response_type: 'code',
			scope: 'openid twf.user twf.organisation twf.organisationUser offline_access',
			state: 'state-1',
			nonce: 'nonce-1',
		});
		expect(request.codeVerifier).toBeUndefined();
	});

	it('generates state and nonce', async () => {
		const request = await new OAuthClient(options).createAuthorizationUrl();

		expect(request.state).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(request.nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(request.state).not.toBe(request.nonce);
	});

	it('uses the twinfield-connect endpoints with PKCE', async () => {
		const oauth = OAuthClient.connect(options);

		const request = await oauth.createAuthorizationUrl({ scopes: [...IDENTITY_SCOPES, 'readBudgets'] });
		const url = new URL(request.url);

		expect(`${url.origin}${url.pathname}`).toBe('https://connect.twinfield.solvebeam.com/authorize');
		expect(oauth.endpoints.token).toBe('https://connect.twinfield.solvebeam.com/token');
		expect(oauth.endpoints.accessTokenValidation).toBe(
			'https://login.twinfield.com/auth/authentication/connect/accesstokenvalidation',
		);
		expect(url.searchParams.get('scope')).toContain('readBudgets');
		expect(request.codeVerifier).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
		expect(url.searchParams.get('code_challenge_method')).toBe('S256');
		expect(url.searchParams.get('code_challenge')).toBe(await codeChallenge(request.codeVerifier ?? ''));
	});

	it('uses the default lifetime for an empty, zero or negative expires_in', async () => {
		for (const expiresIn of ['', 0, -5]) {
			const { fetch } = mockFetch(jsonResponse({ ...token, expires_in: expiresIn }));
			const before = Date.now();

			const tokens = await OAuthClient.connect({ ...options, fetch }).exchangeCode('code-1', { codeVerifier: 'v' });

			expect(tokens.expiresAt).toBeGreaterThanOrEqual(before + 3_600_000);
		}
	});

	it('computes the RFC 7636 S256 code challenge', async () => {
		expect(await codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
			'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
		);
	});

	it('exchanges a code with client_secret_post', async () => {
		const { fetch, requests } = mockFetch(jsonResponse(token));
		const oauth = OAuthClient.connect({ ...options, fetch });
		const before = Date.now();

		const tokens = await oauth.exchangeCode('code-1', { codeVerifier: 'verifier' });

		expect(tokens).toMatchObject({
			accessToken: 'access-token-1',
			refreshToken: 'refresh-token-1',
			tokenType: 'Bearer',
			idToken: token.id_token,
		});
		expect(tokens.expiresAt).toBeGreaterThanOrEqual(before + 3_600_000);
		expect(requests[0]?.url).toBe('https://connect.twinfield.solvebeam.com/token');
		expect(requests[0]?.headers.get('Content-Type')).toBe('application/x-www-form-urlencoded');
		expect(Object.fromEntries(new URLSearchParams(requests[0]?.body))).toEqual({
			grant_type: 'authorization_code',
			code: 'code-1',
			redirect_uri: 'https://app.example/callback',
			code_verifier: 'verifier',
			client_id: 'client',
			client_secret: 'secret',
		});
	});

	it('requires the code verifier when PKCE is on', async () => {
		await expect(OAuthClient.connect(options).exchangeCode('code-1')).rejects.toThrow(OAuthError);
	});

	it('keeps the refresh token when the response has none', async () => {
		const { fetch, requests } = mockFetch(jsonResponse(tokenWithoutRefreshToken));

		const tokens = await new OAuthClient({ ...options, fetch }).refresh('refresh-token-1');

		expect(tokens.refreshToken).toBe('refresh-token-1');
		expect(Object.fromEntries(new URLSearchParams(requests[0]?.body))).toMatchObject({
			grant_type: 'refresh_token',
			refresh_token: 'refresh-token-1',
		});
	});

	it('throws an OAuthError for an error response', async () => {
		const { fetch } = mockFetch(jsonResponse({ error: 'invalid_grant' }, { status: 400 }));

		const error = await new OAuthClient({ ...options, fetch }).refresh('expired').catch((e: unknown) => e);

		expect(error).toBeInstanceOf(OAuthError);
		expect(error).toMatchObject({ message: 'invalid_grant', error: 'invalid_grant', status: 400 });
	});

	it('prefers error_description in the message', async () => {
		const { fetch } = mockFetch(
			jsonResponse({ error: 'invalid_client', error_description: 'Unknown client.' }, { status: 401 }),
		);

		await expect(new OAuthClient({ ...options, fetch }).refresh('x')).rejects.toMatchObject({
			message: 'Unknown client.',
			error: 'invalid_client',
			errorDescription: 'Unknown client.',
		});
	});

	it('validates an access token and resolves the cluster', async () => {
		const { fetch, requests } = mockFetch(jsonResponse(validation));

		const result = await new OAuthClient({ ...options, fetch }).validateAccessToken('a+b');

		expect(result).toEqual({
			expiresAt: 1794165191000,
			organisation: { id: '0b6a5f6e-1111-2222-3333-444455556666', code: 'EXAMPLE' },
			userCode: 'JDOE',
			clusterUrl: 'https://api.accounting.twinfield.com',
			scopes: ['openid', 'twf.user', 'twf.organisationUser', 'twf.organisation', 'offline_access'],
		});
		expect(requests[0]?.method).toBe('GET');
		expect(requests[0]?.url).toBe(
			'https://login.twinfield.com/auth/authentication/connect/accesstokenvalidation?token=a%2Bb',
		);
		expect(requests[0]?.headers.get('Authorization')).toBe('Bearer a+b');
	});

	it('accepts a numeric exp and a space-separated scope', async () => {
		const { fetch } = mockFetch(jsonResponse({ ...validation, exp: 1794165191, scope: 'openid twf.user' }));

		const result = await new OAuthClient({ ...options, fetch }).validateAccessToken('token');

		expect(result.expiresAt).toBe(1794165191000);
		expect(result.scopes).toEqual(['openid', 'twf.user']);
	});

	it('explains a missing cluster claim', async () => {
		const { 'twf.clusterUrl': _, ...withoutCluster } = validation;
		const { fetch } = mockFetch(jsonResponse(withoutCluster));

		await expect(new OAuthClient({ ...options, fetch }).validateAccessToken('token')).rejects.toThrow(
			new UnexpectedResponseError(
				'The access token validation response has no twf.clusterUrl claim: request the scopes twf.organisationUser and twf.organisation at login.',
			),
		);
	});
});
