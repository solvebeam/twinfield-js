import { describe, expect, it, vi } from 'vitest';
import { OAuthClient, RefreshTokenProvider, type Session, type TokenCache } from '../../src/index.js';
import validation from '../fixtures/oauth/access-token-validation.json';
import token from '../fixtures/oauth/token.json';
import { jsonResponse, mockFetch } from '../helpers.js';

const options = { clientId: 'client', clientSecret: 'secret', redirectUri: 'https://app.example/callback' };
const NOW = 1_700_000_000_000;

function mapCache(): TokenCache & { entries: Map<string, Session> } {
	const entries = new Map<string, Session>();

	return {
		entries,
		get: async (key) => entries.get(key),
		set: async (key, value) => {
			entries.set(key, value);
		},
	};
}

function provider(responses: Response[], extra: Partial<ConstructorParameters<typeof RefreshTokenProvider>[0]> = {}) {
	const { fetch, requests } = mockFetch(...responses);
	const tokens = new RefreshTokenProvider({
		oauth: new OAuthClient({ ...options, fetch }),
		refreshToken: 'refresh-token-0',
		now: () => NOW,
		...extra,
	});

	return { tokens, requests };
}

describe('RefreshTokenProvider', () => {
	it('refreshes, validates and reuses the session', async () => {
		const onRefreshToken = vi.fn();
		const { tokens, requests } = provider([jsonResponse(token), jsonResponse(validation)], { onRefreshToken });

		const session = await tokens.getSession();

		expect(session).toEqual({
			accessToken: 'access-token-1',
			expiresAt: expect.any(Number),
			clusterUrl: 'https://api.accounting.twinfield.com',
			userCode: 'JDOE',
			organisation: { id: '0b6a5f6e-1111-2222-3333-444455556666', code: 'EXAMPLE' },
		});
		expect(await tokens.getSession()).toBe(session);
		expect(requests).toHaveLength(2);
		expect(onRefreshToken).toHaveBeenCalledWith('refresh-token-1');
		expect(tokens.refreshToken).toBe('refresh-token-1');
	});

	it('shares one refresh between concurrent callers', async () => {
		const { tokens, requests } = provider([jsonResponse(token), jsonResponse(validation)]);

		const [a, b] = await Promise.all([tokens.getSession(), tokens.getSession()]);

		expect(a).toBe(b);
		expect(requests).toHaveLength(2);
	});

	it('uses a cached session and stores new ones under the old and new refresh token', async () => {
		const cache = mapCache();
		const first = provider([jsonResponse(token), jsonResponse(validation)], { cache });

		const session = await first.tokens.getSession();

		expect(cache.entries.size).toBe(2);
		expect([...cache.entries.keys()].every((key) => /^twinfield\.access_token\.[0-9a-f]{64}$/.test(key))).toBe(true);

		const second = provider([], { cache });
		expect(await second.tokens.getSession()).toEqual(session);
		expect(second.requests).toHaveLength(0);
	});

	it('refreshes after invalidate(), also when the cache still has the refused token', async () => {
		const cache = mapCache();
		const first = provider([jsonResponse(token), jsonResponse(validation)], { cache });
		const refused = await first.tokens.getSession();
		const second = provider([jsonResponse({ ...token, access_token: 'access-token-2' }), jsonResponse(validation)], {
			cache,
			refreshToken: 'refresh-token-1',
		});

		expect(await second.tokens.getSession()).toEqual(refused);

		second.tokens.invalidate(refused);

		expect((await second.tokens.getSession()).accessToken).toBe('access-token-2');
		expect(second.requests).toHaveLength(2);
	});

	it('refreshes a session that is about to expire', async () => {
		const cache = mapCache();
		const { tokens, requests } = provider([jsonResponse(token), jsonResponse(validation)], { cache });

		// A cached session that expires within the margin is not used.
		cache.get = async () => ({
			accessToken: 'old',
			expiresAt: NOW + 30_000,
			clusterUrl: 'https://example.twinfield.com',
			userCode: 'JDOE',
			organisation: { id: 'id', code: 'EXAMPLE' },
		});

		expect((await tokens.getSession()).accessToken).toBe('access-token-1');
		expect(requests).toHaveLength(2);
	});

	it('tries again after a failed refresh', async () => {
		const { tokens } = provider([
			jsonResponse({ error: 'temporarily_unavailable' }, { status: 503 }),
			jsonResponse(token),
			jsonResponse(validation),
		]);

		await expect(tokens.getSession()).rejects.toMatchObject({ error: 'temporarily_unavailable' });
		expect((await tokens.getSession()).accessToken).toBe('access-token-1');
	});
});
