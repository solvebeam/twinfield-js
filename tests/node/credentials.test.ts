import { mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RefreshTokenProvider } from '../../src/index.js';
import { CredentialStore, CredentialsError, defaultCredentials, type Profile } from '../../src/node/index.js';
import validation from '../fixtures/oauth/access-token-validation.json';
import token from '../fixtures/oauth/token.json';
import { jsonResponse, mockFetch } from '../helpers.js';

const CONNECT_URL = 'https://connect.twinfield.solvebeam.com';
const FUTURE = Math.floor(Date.now() / 1000) + 3600;

/** A profile as the PHP twinfield-cli writes it. */
function phpProfile(overrides: Record<string, unknown> = {}) {
	return {
		client_id: 'connect-client',
		client_secret: 'connect-secret',
		redirect_uri: 'http://localhost:8765/callback',
		connect_url: CONNECT_URL,
		refresh_token: 'refresh-token-0',
		organisation_id: '0b6a5f6e-1111-2222-3333-444455556666',
		organisation_code: 'EXAMPLE',
		user_code: 'JDOE',
		cluster_url: 'https://api.accounting.twinfield.com',
		access_token: 'access-token-0',
		expires: FUTURE,
		...overrides,
	};
}

let directory: string;
let store: CredentialStore;

async function writeCredentials(data: unknown): Promise<void> {
	await writeFile(store.path, JSON.stringify(data));
}

async function readCredentials(): Promise<Record<string, Record<string, Record<string, unknown>>>> {
	return JSON.parse(await readFile(store.path, 'utf8')) as Record<string, Record<string, Record<string, unknown>>>;
}

beforeEach(async () => {
	directory = await mkdtemp(join(tmpdir(), 'twinfield-'));
	store = new CredentialStore(join(directory, 'credentials.json'));
});

afterEach(async () => {
	await rm(directory, { recursive: true, force: true });
});

describe('CredentialStore.default', () => {
	it('uses TWINFIELD_CONFIG_DIR, then XDG_CONFIG_HOME, then ~/.config', () => {
		expect(CredentialStore.default({ TWINFIELD_CONFIG_DIR: '/a', XDG_CONFIG_HOME: '/b' }).path).toBe(
			join('/a', 'credentials.json'),
		);
		expect(CredentialStore.default({ XDG_CONFIG_HOME: '/b' }).path).toBe(join('/b', 'twinfield', 'credentials.json'));
		expect(CredentialStore.default({}).path).toMatch(/\.config[/\\]twinfield[/\\]credentials\.json$/);
	});
});

describe('defaultCredentials', () => {
	it('uses a valid access token of a PHP login without any request', async () => {
		await writeCredentials({ connect_clients: [], profiles: { default: phpProfile() } });
		const { fetch, requests } = mockFetch();

		const tokens = await defaultCredentials({ store, env: {}, fetch });

		expect(await tokens.getSession()).toEqual({
			accessToken: 'access-token-0',
			expiresAt: FUTURE * 1000,
			clusterUrl: 'https://api.accounting.twinfield.com',
			userCode: 'JDOE',
			organisation: { id: '0b6a5f6e-1111-2222-3333-444455556666', code: 'EXAMPLE' },
		});
		expect(requests).toHaveLength(0);
	});

	it('refreshes an expired access token through twinfield-connect and writes the tokens back', async () => {
		await writeCredentials({ other: true, profiles: { default: phpProfile({ expires: 1 }) } });
		const { fetch, requests } = mockFetch(jsonResponse(token), jsonResponse(validation));

		const session = await (await defaultCredentials({ store, env: {}, fetch })).getSession();

		expect(session.accessToken).toBe('access-token-1');
		expect(requests[0]?.url).toBe(`${CONNECT_URL}/token`);
		expect(new URLSearchParams(requests[0]?.body)).toEqual(
			new URLSearchParams({
				grant_type: 'refresh_token',
				refresh_token: 'refresh-token-0',
				client_id: 'connect-client',
				client_secret: 'connect-secret',
			}),
		);

		const data = await readCredentials();
		expect(data.other).toBe(true);
		expect(data.profiles?.default).toMatchObject({
			refresh_token: 'refresh-token-1',
			access_token: 'access-token-1',
			cluster_url: 'https://api.accounting.twinfield.com',
			connect_url: CONNECT_URL,
		});
		expect(data.profiles?.default?.expires).toBe(Math.floor(session.expiresAt / 1000));
		expect((await stat(store.path)).mode & 0o777).toBe(0o600);
	});

	it('refreshes a valid access token in the file after invalidate()', async () => {
		await writeCredentials({ profiles: { default: phpProfile() } });
		const { fetch, requests } = mockFetch(jsonResponse(token), jsonResponse(validation));
		const tokens = await defaultCredentials({ store, env: {}, fetch });
		const refused = await tokens.getSession();

		await tokens.invalidate?.(refused);

		expect((await tokens.getSession()).accessToken).toBe('access-token-1');
		expect(requests).toHaveLength(2);
		expect((await readCredentials()).profiles?.default?.access_token).toBe('access-token-1');
	});

	it('uses TWINFIELD_PROFILE', async () => {
		await writeCredentials({ profiles: { acme: phpProfile({ organisation_code: 'ACME' }) } });

		const tokens = await defaultCredentials({ store, env: { TWINFIELD_PROFILE: 'acme' } });

		expect((await tokens.getSession()).organisation.code).toBe('ACME');
	});

	it('tells how to log in when there is no login', async () => {
		await expect(defaultCredentials({ store, env: {} })).rejects.toThrow('Log in with: npx twf login');
		await expect(defaultCredentials({ store, env: {}, profile: 'acme' })).rejects.toThrow(
			'npx twf login --profile=acme',
		);
	});

	it('asks to log in again when the refresh token is refused, and keeps the file', async () => {
		const data = { profiles: { default: phpProfile({ expires: 1 }) } };
		await writeCredentials(data);
		const { fetch } = mockFetch(jsonResponse({ error: 'invalid_grant' }, { status: 400 }));

		const tokens = await defaultCredentials({ store, env: {}, fetch });

		const error = await tokens.getSession().catch((error: unknown) => error);

		expect(error).toBeInstanceOf(CredentialsError);
		expect((error as Error).message).toMatch(/expired or was revoked.*npx twf login/);
		expect(await readCredentials()).toEqual(data);
	});

	it('uses TWINFIELD_REFRESH_TOKEN with a twinfield-connect client from the environment', async () => {
		const { fetch, requests } = mockFetch(jsonResponse(token), jsonResponse(validation));

		const tokens = await defaultCredentials({
			store,
			fetch,
			env: {
				TWINFIELD_REFRESH_TOKEN: 'env-refresh-token',
				TWINFIELD_CONNECT_CLIENT_ID: 'id',
				TWINFIELD_CONNECT_CLIENT_SECRET: 'secret',
			},
		});

		expect(tokens).toBeInstanceOf(RefreshTokenProvider);
		expect((await tokens.getSession()).accessToken).toBe('access-token-1');
		expect(requests[0]?.url).toBe(`${CONNECT_URL}/token`);
		expect(new URLSearchParams(requests[0]?.body).get('refresh_token')).toBe('env-refresh-token');
	});

	it('refuses TWINFIELD_REFRESH_TOKEN without a client', async () => {
		await expect(defaultCredentials({ store, env: { TWINFIELD_REFRESH_TOKEN: 'x' } })).rejects.toThrow(
			'TWINFIELD_CONNECT_CLIENT_ID',
		);
	});
});

describe('CredentialStore', () => {
	it('stores the twinfield-connect client and removes profiles', async () => {
		await store.saveConnectClient(CONNECT_URL, {
			clientId: 'id',
			clientSecret: 'secret',
			redirectUri: 'http://localhost:8765/callback',
		});
		await writeCredentials({ ...(await readCredentials()), profiles: { default: phpProfile() } });

		expect(await store.connectClient(CONNECT_URL)).toEqual({
			clientId: 'id',
			clientSecret: 'secret',
			redirectUri: 'http://localhost:8765/callback',
		});
		expect(await store.removeProfile('default')).toBe(true);
		expect(await store.removeProfile('default')).toBe(false);
		expect(await store.profile('default')).toBeUndefined();
		expect(await store.connectClient(CONNECT_URL)).toBeDefined();
	});

	it('reports a broken file', async () => {
		await writeFile(store.path, '{');

		await expect(store.profile('default')).rejects.toThrow('is not valid JSON');
	});

	it('reports a file that is no JSON object', async () => {
		await writeFile(store.path, '[1]');

		await expect(store.profiles()).rejects.toThrow('is not a JSON object');
	});

	it('reads an empty file, and the empty maps PHP writes as []', async () => {
		await writeFile(store.path, ' \n');

		expect(await store.profiles()).toEqual(new Map());

		await writeCredentials({ profiles: [], connect_clients: [] });

		expect(await store.profiles()).toEqual(new Map());
		expect(await store.connectClient(CONNECT_URL)).toBeUndefined();
	});

	it('lists the profiles, skipping entries that are no object', async () => {
		await writeCredentials({ profiles: { default: phpProfile(), acme: phpProfile({ user_code: 'ACME' }), broken: 1 } });

		const profiles = await store.profiles();

		expect([...profiles.keys()]).toEqual(['default', 'acme']);
		expect(profiles.get('acme')?.userCode).toBe('ACME');
	});

	it('ignores a twinfield-connect client without secret or redirect URI', async () => {
		await writeCredentials({ connect_clients: { [CONNECT_URL]: { client_id: 'id', client_secret: 'secret' } } });

		expect(await store.connectClient(CONNECT_URL)).toBeUndefined();
	});

	it('saves a profile that only its owner can read, and keeps the rest of the file', async () => {
		await writeCredentials({ profiles: { acme: phpProfile() }, other: true });

		await store.saveProfile('default', (await store.profile('acme')) as Profile);

		const data = await readCredentials();

		expect(Object.keys(data.profiles ?? {})).toEqual(['acme', 'default']);
		expect(data.other).toBe(true);

		if (process.platform !== 'win32') {
			expect((await stat(store.path)).mode & 0o777).toBe(0o600);
		}
	});

	it('takes over a lock that a process left behind', async () => {
		await writeCredentials({ profiles: { default: phpProfile() } });
		await writeFile(`${store.path}.lock`, '');
		const old = new Date(Date.now() - 60_000);
		await utimes(`${store.path}.lock`, old, old);

		expect(await store.removeProfile('default')).toBe(true);
		await expect(stat(`${store.path}.lock`)).rejects.toThrow();
	});

	it('refuses to refresh a profile that does not exist', async () => {
		await expect(store.refresh('default')).rejects.toThrow(CredentialsError);
	});

	it('does not refresh a valid access token that Twinfield did not refuse', async () => {
		await writeCredentials({ profiles: { default: phpProfile() } });
		const { fetch, requests } = mockFetch();

		expect((await store.refresh('default', fetch)).accessToken).toBe('access-token-0');
		expect(requests).toHaveLength(0);
	});

	it('reports another refresh failure without asking to log in again', async () => {
		await writeCredentials({ profiles: { default: phpProfile({ expires: 1 }) } });
		const { fetch } = mockFetch(new Response('<html>Forbidden</html>', { status: 403 }));

		const error = await store.refresh('default', fetch).catch((error: unknown) => error);

		expect(error).toBeInstanceOf(CredentialsError);
		expect((error as Error).message).toMatch(/^Refreshing the Twinfield login failed/);
	});
});
