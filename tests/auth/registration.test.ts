import { describe, expect, it } from 'vitest';
import { OAuthError, registerConnectClient } from '../../src/index.js';
import { jsonResponse, mockFetch } from '../helpers.js';

describe('registerConnectClient', () => {
	it('registers a client with twinfield-connect', async () => {
		const { fetch, requests } = mockFetch(jsonResponse({ client_id: 'id', client_secret: 'secret' }, { status: 201 }));

		const client = await registerConnectClient({
			clientName: 'My application',
			redirectUris: ['http://localhost:3000/callback'],
			fetch,
		});

		expect(client).toEqual({ clientId: 'id', clientSecret: 'secret' });
		expect(requests[0]?.url).toBe('https://connect.twinfield.solvebeam.com/register');
		expect(requests[0]?.method).toBe('POST');
		expect(JSON.parse(requests[0]?.body ?? '')).toEqual({
			client_name: 'My application',
			redirect_uris: ['http://localhost:3000/callback'],
		});
	});

	it('throws the error of twinfield-connect', async () => {
		const { fetch } = mockFetch(
			jsonResponse(
				{ error: 'invalid_redirect_uri', error_description: 'http is only allowed on localhost' },
				{ status: 400 },
			),
		);

		const registration = registerConnectClient({
			clientName: 'x',
			redirectUris: ['http://example.com/'],
			baseUrl: 'http://localhost:8787/',
			fetch,
		});

		await expect(registration).rejects.toBeInstanceOf(OAuthError);
		await expect(registration).rejects.toMatchObject({ error: 'invalid_redirect_uri', status: 400 });
	});
});
