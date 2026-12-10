import type { AccessTokenProvider, Session } from './access-token-provider.js';
import type { OAuthClient } from './oauth-client.js';
import { hex, sha256 } from './pkce.js';

/**
 * A store for sessions, shared between requests or processes, e.g. backed by Cloudflare KV, Redis or a `Map`.
 * Values are plain JSON-serializable objects.
 */
export interface TokenCache {
	get(key: string): Promise<Session | undefined | null>;
	/** `expiresAt` is in milliseconds since the epoch; the entry may be dropped after that. */
	set(key: string, value: Session, expiresAt: number): Promise<void>;
}

export interface RefreshTokenProviderOptions {
	oauth: OAuthClient;
	refreshToken: string;
	cache?: TokenCache | undefined;
	/**
	 * Called when Twinfield rotates the refresh token. Store the new one: the old one may stop working.
	 * The token refresh waits for it to settle.
	 */
	onRefreshToken?: ((refreshToken: string) => void | Promise<void>) | undefined;
	/** Refresh this many milliseconds before the access token expires. Default 60 000. */
	expiryMargin?: number | undefined;
	/** For tests. */
	now?: (() => number) | undefined;
}

/**
 * Gets access tokens with a refresh token: refreshes when the token is about to expire, validates each new
 * token once to learn the cluster URL and organisation, and shares the result through an optional cache.
 * Concurrent calls wait for the same refresh.
 */
export class RefreshTokenProvider implements AccessTokenProvider {
	readonly #oauth: OAuthClient;
	readonly #cache: TokenCache | undefined;
	readonly #onRefreshToken: ((refreshToken: string) => void | Promise<void>) | undefined;
	readonly #expiryMargin: number;
	readonly #now: () => number;
	#refreshToken: string;
	#session: Session | undefined;
	#pending: Promise<Session> | undefined;
	/** The access token Twinfield refused: not taken from the cache again. */
	#rejected: string | undefined;

	constructor(options: RefreshTokenProviderOptions) {
		if (options.refreshToken === '') {
			throw new TypeError('The refresh token cannot be empty.');
		}

		this.#oauth = options.oauth;
		this.#refreshToken = options.refreshToken;
		this.#cache = options.cache;
		this.#onRefreshToken = options.onRefreshToken;
		this.#expiryMargin = options.expiryMargin ?? 60_000;
		this.#now = options.now ?? Date.now;
	}

	/** The latest refresh token: store it when it changed, Twinfield may rotate it. */
	get refreshToken(): string {
		return this.#refreshToken;
	}

	/**
	 * A refresh is shared by all callers waiting for it, so it is not aborted with the signal of one of them.
	 */
	async getSession(): Promise<Session> {
		if (this.#isValid(this.#session)) {
			return this.#session;
		}

		this.#pending ??= this.#load().finally(() => {
			this.#pending = undefined;
		});

		return this.#pending;
	}

	/** Forgets the refused access token of `session`; the next `getSession()` refreshes, unless another process did. */
	invalidate(session: Session): void {
		this.#rejected = session.accessToken;

		if (this.#session?.accessToken === session.accessToken) {
			this.#session = undefined;
		}
	}

	async #load(): Promise<Session> {
		const usedRefreshToken = this.#refreshToken;

		if (this.#cache) {
			const cached = await this.#cache.get(await cacheKey(usedRefreshToken));

			if (this.#isValid(cached) && cached.accessToken !== this.#rejected) {
				this.#session = cached;

				return cached;
			}
		}

		const tokens = await this.#oauth.refresh(usedRefreshToken);
		const validation = await this.#oauth.validateAccessToken(tokens.accessToken);
		const session: Session = {
			accessToken: tokens.accessToken,
			expiresAt: Math.min(tokens.expiresAt, validation.expiresAt),
			clusterUrl: validation.clusterUrl,
			userCode: validation.userCode,
			organisation: validation.organisation,
		};

		if (tokens.refreshToken !== undefined && tokens.refreshToken !== usedRefreshToken) {
			this.#refreshToken = tokens.refreshToken;
			await this.#onRefreshToken?.(tokens.refreshToken);
		}

		this.#session = session;

		if (this.#cache) {
			// Under the old and the new refresh token: other processes may still hold the old one.
			for (const refreshToken of new Set([usedRefreshToken, this.#refreshToken])) {
				await this.#cache.set(await cacheKey(refreshToken), session, session.expiresAt);
			}
		}

		return session;
	}

	#isValid(session: Session | undefined | null): session is Session {
		return (
			typeof session === 'object' &&
			session !== null &&
			typeof session.accessToken === 'string' &&
			typeof session.clusterUrl === 'string' &&
			typeof session.userCode === 'string' &&
			typeof session.organisation?.id === 'string' &&
			typeof session.organisation?.code === 'string' &&
			typeof session.expiresAt === 'number' &&
			session.expiresAt - this.#expiryMargin > this.#now()
		);
	}
}

/** `twinfield.access_token.<sha256 hex of the refresh token>`: the refresh token itself never ends up in a key. */
async function cacheKey(refreshToken: string): Promise<string> {
	return `twinfield.access_token.${hex(await sha256(refreshToken))}`;
}
