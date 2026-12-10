import { checkTimeout, withTimeout } from '../abort.js';
import { UnexpectedResponseError } from '../errors.js';
import { type AccessTokenValidation, accessTokenValidationFromResponse } from './access-token-validation.js';
import { checkNonce } from './id-token.js';
import { OAuthError } from './oauth-error.js';
import { codeChallenge, randomToken } from './pkce.js';
import { IDENTITY_SCOPES } from './scopes.js';
import { type TokenSet, tokenSetFromResponse } from './token-set.js';
import { type UserInfo, userInfoFromResponse } from './user-info.js';

export interface OAuthEndpoints {
	authorize: string;
	token: string;
	/** Always Twinfield's own endpoint, also when logging in through twinfield-connect. */
	accessTokenValidation: string;
	/** Always Twinfield's own endpoint, also when logging in through twinfield-connect. */
	userInfo: string;
}

const TWINFIELD_LOGIN = 'https://login.twinfield.com/auth/authentication/connect';

/** Wolters Kluwer Identity, for apps with their own Twinfield client ID. */
export const TWINFIELD_ENDPOINTS: Readonly<OAuthEndpoints> = {
	authorize: `${TWINFIELD_LOGIN}/authorize`,
	token: `${TWINFIELD_LOGIN}/token`,
	accessTokenValidation: `${TWINFIELD_LOGIN}/accesstokenvalidation`,
	userInfo: `${TWINFIELD_LOGIN}/userinfo`,
};

export const TWINFIELD_CONNECT_URL = 'https://connect.twinfield.solvebeam.com';

/**
 * twinfield-connect, the OAuth proxy of SolveBeam for apps without their own Twinfield client ID.
 * Register a client with `POST https://connect.twinfield.solvebeam.com/register`.
 */
export function connectEndpoints(baseUrl: string = TWINFIELD_CONNECT_URL): OAuthEndpoints {
	const base = baseUrl.replace(/\/+$/, '');

	return {
		authorize: `${base}/authorize`,
		token: `${base}/token`,
		accessTokenValidation: TWINFIELD_ENDPOINTS.accessTokenValidation,
		userInfo: TWINFIELD_ENDPOINTS.userInfo,
	};
}

export interface OAuthClientOptions {
	clientId: string;
	clientSecret: string;
	redirectUri: string;
	/** Defaults to {@link TWINFIELD_ENDPOINTS}. */
	endpoints?: Partial<OAuthEndpoints> | undefined;
	/** Send a PKCE S256 code challenge. Required by twinfield-connect; off by default for Twinfield. */
	pkce?: boolean | undefined;
	fetch?: typeof fetch | undefined;
	/**
	 * Milliseconds that one request to the login server may take. Default 30 000: a token refresh that hangs would
	 * otherwise block every request waiting for it.
	 */
	timeout?: number | undefined;
}

export interface ConnectOAuthClientOptions extends Omit<OAuthClientOptions, 'endpoints' | 'pkce'> {
	/** Defaults to {@link TWINFIELD_CONNECT_URL}. */
	baseUrl?: string | undefined;
}

export interface AuthorizationUrlOptions {
	/** Defaults to {@link IDENTITY_SCOPES}. A list you pass replaces it, so include the identity scopes. */
	scopes?: readonly string[] | undefined;
	/** Defaults to a random value. */
	state?: string | undefined;
	/** Defaults to a random value. Pass it to {@link OAuthClient.exchangeCode} to check the ID token. */
	nonce?: string | undefined;
	/** Overrides the client's `pkce` setting. */
	pkce?: boolean | undefined;
}

export interface AuthorizationRequest {
	/** Redirect the user here. */
	url: string;
	/** Store it (e.g. in a cookie) and compare it with the `state` of the callback. */
	state: string;
	/** Store it with the state and pass it to {@link OAuthClient.exchangeCode}, which checks the ID token. */
	nonce: string;
	/** Store it with the state and pass it to {@link OAuthClient.exchangeCode}; set when PKCE is on. */
	codeVerifier: string | undefined;
}

export interface RequestOptions {
	signal?: AbortSignal | undefined;
}

export interface ExchangeCodeOptions extends RequestOptions {
	codeVerifier?: string | undefined;
	/**
	 * The `nonce` of the authorization request: the ID token must have it, against replayed tokens. Needs the
	 * `openid` scope.
	 */
	nonce?: string | undefined;
}

/**
 * OAuth 2.0 / OpenID Connect client for Twinfield: authorization URL, code exchange, refresh and access token
 * validation. Works the same for Twinfield and twinfield-connect, only the endpoints differ.
 */
export class OAuthClient {
	readonly clientId: string;
	readonly redirectUri: string;
	readonly endpoints: Readonly<OAuthEndpoints>;
	readonly pkce: boolean;
	readonly #clientSecret: string;
	readonly #fetch: typeof fetch;
	readonly #timeout: number | undefined;

	constructor(options: OAuthClientOptions) {
		this.clientId = options.clientId;
		this.#clientSecret = options.clientSecret;
		this.redirectUri = options.redirectUri;
		this.endpoints = { ...TWINFIELD_ENDPOINTS, ...stripUndefined(options.endpoints ?? {}) };
		this.pkce = options.pkce ?? false;
		this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
		this.#timeout = checkTimeout(options.timeout ?? 30_000);
	}

	/** A client for twinfield-connect, with PKCE on. */
	static connect(options: ConnectOAuthClientOptions): OAuthClient {
		const { baseUrl, ...rest } = options;

		return new OAuthClient({ ...rest, endpoints: connectEndpoints(baseUrl), pkce: true });
	}

	async createAuthorizationUrl(options: AuthorizationUrlOptions = {}): Promise<AuthorizationRequest> {
		const state = options.state ?? randomToken();
		const nonce = options.nonce ?? randomToken();
		const pkce = options.pkce ?? this.pkce;
		const codeVerifier = pkce ? randomToken(48) : undefined;
		const url = new URL(this.endpoints.authorize);

		url.searchParams.set('client_id', this.clientId);
		url.searchParams.set('redirect_uri', this.redirectUri);
		url.searchParams.set('response_type', 'code');
		url.searchParams.set('scope', (options.scopes ?? IDENTITY_SCOPES).join(' '));
		url.searchParams.set('state', state);
		url.searchParams.set('nonce', nonce);

		if (codeVerifier !== undefined) {
			url.searchParams.set('code_challenge', await codeChallenge(codeVerifier));
			url.searchParams.set('code_challenge_method', 'S256');
		}

		return { url: url.toString(), state, nonce, codeVerifier };
	}

	/** Exchanges the `code` of the callback (valid for 5 minutes) for tokens. */
	async exchangeCode(code: string, options: ExchangeCodeOptions = {}): Promise<TokenSet> {
		const params: Record<string, string> = {
			grant_type: 'authorization_code',
			code,
			redirect_uri: this.redirectUri,
		};

		if (options.codeVerifier !== undefined) {
			params.code_verifier = options.codeVerifier;
		} else if (this.pkce) {
			throw new OAuthError(
				'This client uses PKCE: pass the codeVerifier of the authorization request.',
				'invalid_request',
			);
		}

		const tokens = await this.#tokenRequest(params, options.signal);

		if (options.nonce !== undefined) {
			checkNonce(tokens.idToken, options.nonce);
		}

		return tokens;
	}

	/**
	 * Gets a new access token. The returned `refreshToken` is the new one when it rotated, otherwise the one
	 * you passed. Throws {@link OAuthError} (e.g. `invalid_grant`) when the user has to log in again.
	 */
	async refresh(refreshToken: string, options: RequestOptions = {}): Promise<TokenSet> {
		const tokens = await this.#tokenRequest(
			{ grant_type: 'refresh_token', refresh_token: refreshToken },
			options.signal,
		);

		return { ...tokens, refreshToken: tokens.refreshToken ?? refreshToken };
	}

	/** Asks Twinfield who the access token belongs to and which cluster to call. */
	async validateAccessToken(accessToken: string, options: RequestOptions = {}): Promise<AccessTokenValidation> {
		if (accessToken === '') {
			throw new OAuthError('Access token is missing', 'token_missing');
		}

		const url = new URL(this.endpoints.accessTokenValidation);
		url.searchParams.set('token', accessToken);

		const response = await this.#fetch(url, {
			headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
			signal: withTimeout(options.signal, this.#timeout) ?? null,
		});

		return accessTokenValidationFromResponse(await readJson(response));
	}

	/**
	 * Asks Twinfield who the user of the access token is (`userinfo`, OpenID Connect).
	 *
	 * @throws OAuthError When Twinfield refuses the token.
	 * @throws UnexpectedResponseError When a claim is missing, e.g. because a scope was not requested.
	 */
	async userInfo(accessToken: string, options: RequestOptions = {}): Promise<UserInfo> {
		if (accessToken === '') {
			throw new OAuthError('Access token is missing', 'token_missing');
		}

		const response = await this.#fetch(this.endpoints.userInfo, {
			headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
			signal: withTimeout(options.signal, this.#timeout) ?? null,
		});

		return userInfoFromResponse(await readJson(response));
	}

	async #tokenRequest(params: Record<string, string>, signal: AbortSignal | undefined): Promise<TokenSet> {
		const response = await this.#fetch(this.endpoints.token, {
			method: 'POST',
			headers: {
				Accept: 'application/json',
				'Content-Type': 'application/x-www-form-urlencoded',
			},
			body: new URLSearchParams({ ...params, client_id: this.clientId, client_secret: this.#clientSecret }),
			signal: withTimeout(signal, this.#timeout) ?? null,
		});

		return tokenSetFromResponse(await readJson(response));
	}
}

/** Reads a JSON body; throws {@link OAuthError} for an error status. @internal */
export async function readJson(response: Response): Promise<unknown> {
	const text = await response.text();
	let body: unknown;

	try {
		body = text === '' ? undefined : JSON.parse(text);
	} catch {
		body = undefined;
	}

	if (!response.ok) {
		throw OAuthError.fromResponse(response, body);
	}

	if (body === undefined) {
		throw new UnexpectedResponseError(`Expected a JSON response, received HTTP ${response.status}.`);
	}

	return body;
}

function stripUndefined<T extends object>(value: T): Partial<T> {
	return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}
