/// <reference types="node" />
import type { AccessTokenProvider, Session } from '../auth/access-token-provider.js';
import { type OAuthClient, TWINFIELD_CONNECT_URL } from '../auth/oauth-client.js';
import { RefreshTokenProvider } from '../auth/refresh-token-provider.js';
import { CredentialStore, type Env, envValue } from './credential-store.js';
import { CredentialsError } from './errors.js';
import { REDIRECT_URI } from './login.js';
import { hasValidAccessToken, oauthClientFor, type Profile, sessionOf } from './profile.js';

export interface DefaultCredentialsOptions {
	/** A profile of `twf login`. Defaults to `TWINFIELD_PROFILE`, else `default`. */
	profile?: string | undefined;
	/** Defaults to {@link CredentialStore.default}. */
	store?: CredentialStore | undefined;
	/** Defaults to `process.env`. */
	env?: Env | undefined;
	fetch?: typeof fetch | undefined;
}

/**
 * The Twinfield login for tests, examples and scripts, like Application Default Credentials of Google Cloud:
 *
 * ```ts
 * const twinfield = new Twinfield({ tokens: await defaultCredentials() });
 * ```
 *
 * It uses, in this order:
 *
 * 1. Environment variables, for CI and only when you name no profile: `TWINFIELD_REFRESH_TOKEN` with
 *    `TWINFIELD_CLIENT_ID` and `TWINFIELD_CLIENT_SECRET` (your own Twinfield client), or with
 *    `TWINFIELD_CONNECT_CLIENT_ID` and `TWINFIELD_CONNECT_CLIENT_SECRET` (twinfield-connect).
 * 2. The profile of `npx twf login` in `~/.config/twinfield/credentials.json`: the given profile, else
 *    `TWINFIELD_PROFILE`, else `default`. The PHP `vendor/bin/twf login` writes the same file.
 *
 * In an application where users log in themselves, use {@link RefreshTokenProvider} and store the refresh tokens
 * yourself.
 */
export async function defaultCredentials(options: DefaultCredentialsOptions = {}): Promise<AccessTokenProvider> {
	const env = options.env ?? process.env;
	const refreshToken = envValue(env, 'TWINFIELD_REFRESH_TOKEN');

	if (options.profile === undefined && refreshToken !== undefined) {
		return new RefreshTokenProvider({ oauth: environmentClient(env, options.fetch), refreshToken });
	}

	const profile = options.profile ?? envValue(env, 'TWINFIELD_PROFILE') ?? 'default';
	const store = options.store ?? CredentialStore.default(env);

	if ((await store.profile(profile)) === undefined) {
		throw CredentialsError.notLoggedIn(profile);
	}

	return new ProfileTokenProvider(store, profile, options.fetch);
}

function environmentClient(env: Env, fetch: typeof globalThis.fetch | undefined): OAuthClient {
	const redirectUri = envValue(env, 'TWINFIELD_REDIRECT_URI') ?? REDIRECT_URI;
	const clientId = envValue(env, 'TWINFIELD_CLIENT_ID');
	const clientSecret = envValue(env, 'TWINFIELD_CLIENT_SECRET');

	if (clientId !== undefined && clientSecret !== undefined) {
		return oauthClientFor({ clientId, clientSecret, redirectUri, connectUrl: null }, fetch);
	}

	const connectClientId = envValue(env, 'TWINFIELD_CONNECT_CLIENT_ID');
	const connectClientSecret = envValue(env, 'TWINFIELD_CONNECT_CLIENT_SECRET');

	if (connectClientId !== undefined && connectClientSecret !== undefined) {
		const connectUrl = envValue(env, 'TWINFIELD_CONNECT_URL') ?? TWINFIELD_CONNECT_URL;

		return oauthClientFor(
			{ clientId: connectClientId, clientSecret: connectClientSecret, redirectUri, connectUrl },
			fetch,
		);
	}

	throw new CredentialsError(
		'TWINFIELD_REFRESH_TOKEN is set, but TWINFIELD_CLIENT_ID and TWINFIELD_CLIENT_SECRET are not, ' +
			'nor TWINFIELD_CONNECT_CLIENT_ID and TWINFIELD_CONNECT_CLIENT_SECRET.',
	);
}

/**
 * Access tokens of a profile in the credentials file. A valid access token in the file is used as it is; an
 * expired one is refreshed and the new tokens are written back.
 */
export class ProfileTokenProvider implements AccessTokenProvider {
	readonly #store: CredentialStore;
	readonly #profile: string;
	readonly #fetch: typeof fetch | undefined;
	#current: Profile | undefined;
	#pending: Promise<Session> | undefined;
	#rejected: string | undefined;

	constructor(store: CredentialStore, profile = 'default', fetch?: typeof globalThis.fetch) {
		this.#store = store;
		this.#profile = profile;
		this.#fetch = fetch;
	}

	async getSession(): Promise<Session> {
		if (this.#current !== undefined && hasValidAccessToken(this.#current)) {
			return sessionOf(this.#current);
		}

		this.#pending ??= this.#load().finally(() => {
			this.#pending = undefined;
		});

		return this.#pending;
	}

	/** Forgets the refused access token of `session`; the next `getSession()` refreshes it in the file. */
	invalidate(session: Session): void {
		this.#rejected = session.accessToken;

		if (this.#current?.accessToken === session.accessToken) {
			this.#current = undefined;
		}
	}

	async #load(): Promise<Session> {
		let profile = await this.#store.profile(this.#profile);

		if (profile === undefined) {
			throw CredentialsError.notLoggedIn(this.#profile);
		}

		if (!hasValidAccessToken(profile) || profile.accessToken === this.#rejected) {
			profile = await this.#store.refresh(this.#profile, this.#fetch, this.#rejected);
		}

		this.#current = profile;

		return sessionOf(profile);
	}
}
