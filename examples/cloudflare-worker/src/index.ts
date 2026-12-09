/**
 * Twinfield on Cloudflare Workers: log in, then list the offices.
 *
 *   GET /login     redirects to Twinfield (or twinfield-connect)
 *   GET /callback  exchanges the code and stores the refresh token in KV
 *   GET /offices   lists the offices as JSON
 *
 * A demo for one user: the refresh token is stored under a single KV key. A real app stores it per user.
 */
import {
	OAuthClient,
	OAuthError,
	RefreshTokenProvider,
	type Session,
	type TokenCache,
	Twinfield,
	TwinfieldError,
} from '@solvebeam/twinfield';

interface Env {
	TWINFIELD: KVNamespace;
	TWINFIELD_CLIENT_ID: string;
	TWINFIELD_CLIENT_SECRET: string;
	TWINFIELD_LOGIN?: 'connect' | 'twinfield';
}

const REFRESH_TOKEN_KEY = 'refresh_token';
const LOGIN_COOKIE = 'twinfield_login';

export default {
	async fetch(request, env): Promise<Response> {
		const url = new URL(request.url);
		const oauth = oauthClient(env, `${url.origin}/callback`);

		try {
			switch (url.pathname) {
				case '/login':
					return await login(oauth);
				case '/callback':
					return await callback(request, env, oauth);
				case '/offices':
					return await offices(env, oauth);
				default:
					return new Response('<a href="/login">Log in with Twinfield</a>', {
						headers: { 'Content-Type': 'text/html; charset=utf-8' },
					});
			}
		} catch (error) {
			if (error instanceof OAuthError && error.error === 'invalid_grant') {
				// The refresh token expired or was revoked: log in again.
				return Response.redirect(`${url.origin}/login`, 302);
			}

			if (error instanceof TwinfieldError) {
				return Response.json({ error: error.name, message: error.message }, { status: 502 });
			}

			throw error;
		}
	},
} satisfies ExportedHandler<Env>;

function oauthClient(env: Env, redirectUri: string): OAuthClient {
	const options = { clientId: env.TWINFIELD_CLIENT_ID, clientSecret: env.TWINFIELD_CLIENT_SECRET, redirectUri };

	return env.TWINFIELD_LOGIN === 'twinfield' ? new OAuthClient(options) : OAuthClient.connect(options);
}

async function login(oauth: OAuthClient): Promise<Response> {
	const { url, state, codeVerifier } = await oauth.createAuthorizationUrl();
	const cookie = encodeURIComponent(JSON.stringify({ state, codeVerifier }));

	return new Response(null, {
		status: 302,
		headers: {
			Location: url,
			'Set-Cookie': `${LOGIN_COOKIE}=${cookie}; Path=/callback; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
		},
	});
}

async function callback(request: Request, env: Env, oauth: OAuthClient): Promise<Response> {
	const url = new URL(request.url);
	const error = url.searchParams.get('error');

	if (error !== null) {
		return new Response(`Login failed: ${url.searchParams.get('error_description') ?? error}`, { status: 400 });
	}

	const login = readLoginCookie(request);
	const code = url.searchParams.get('code');

	if (login === undefined || code === null || url.searchParams.get('state') !== login.state) {
		return new Response('Invalid login state, try again.', { status: 400 });
	}

	const tokens = await oauth.exchangeCode(code, { codeVerifier: login.codeVerifier });

	if (tokens.refreshToken === undefined) {
		return new Response('No refresh token: request the offline_access scope.', { status: 400 });
	}

	await env.TWINFIELD.put(REFRESH_TOKEN_KEY, tokens.refreshToken);

	return new Response(null, {
		status: 302,
		headers: {
			Location: `${url.origin}/offices`,
			'Set-Cookie': `${LOGIN_COOKIE}=; Path=/callback; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
		},
	});
}

async function offices(env: Env, oauth: OAuthClient): Promise<Response> {
	const refreshToken = await env.TWINFIELD.get(REFRESH_TOKEN_KEY);

	if (refreshToken === null) {
		return new Response('Not logged in: open /login first.', { status: 401 });
	}

	const twinfield = new Twinfield({
		tokens: new RefreshTokenProvider({
			oauth,
			refreshToken,
			cache: kvTokenCache(env.TWINFIELD),
			// Twinfield may rotate the refresh token: keep the new one.
			onRefreshToken: (token) => env.TWINFIELD.put(REFRESH_TOKEN_KEY, token),
		}),
	});

	return Response.json(await twinfield.offices.list());
}

/** Shares access tokens between requests and isolates, until they expire. */
function kvTokenCache(kv: KVNamespace): TokenCache {
	return {
		get: (key) => kv.get<Session>(key, 'json'),
		set: async (key, value, expiresAt) => {
			// KV needs an expiration at least 60 seconds ahead.
			const expiration = Math.max(Math.floor(expiresAt / 1000), Math.floor(Date.now() / 1000) + 60);
			await kv.put(key, JSON.stringify(value), { expiration });
		},
	};
}

function readLoginCookie(request: Request): { state: string; codeVerifier: string | undefined } | undefined {
	const cookie = request.headers
		.get('Cookie')
		?.split(';')
		.map((part) => part.trim())
		.find((part) => part.startsWith(`${LOGIN_COOKIE}=`));

	if (cookie === undefined) {
		return undefined;
	}

	let value: unknown;

	try {
		value = JSON.parse(decodeURIComponent(cookie.slice(LOGIN_COOKIE.length + 1)));
	} catch {
		return undefined;
	}

	if (typeof value !== 'object' || value === null || !('state' in value) || typeof value.state !== 'string') {
		return undefined;
	}

	const codeVerifier = 'codeVerifier' in value ? value.codeVerifier : undefined;

	if (codeVerifier !== undefined && typeof codeVerifier !== 'string') {
		return undefined;
	}

	return { state: value.state, codeVerifier };
}
