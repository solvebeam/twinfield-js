import { UnexpectedResponseError } from '../errors.js';
import { readJson, TWINFIELD_CONNECT_URL } from './oauth-client.js';

export interface ConnectClientRegistrationOptions {
	/** 1 to 100 characters. Users see it on the page of twinfield-connect before they go to Twinfield. */
	clientName: string;
	/** 1 to 10 URLs: `https`, or `http` on `localhost`, `127.0.0.1` or `[::1]`. */
	redirectUris: readonly string[];
	/** Defaults to {@link TWINFIELD_CONNECT_URL}. */
	baseUrl?: string | undefined;
	fetch?: typeof fetch | undefined;
	signal?: AbortSignal | undefined;
}

/** A client of twinfield-connect. Store both: the secret is not shown again. */
export interface ConnectClient {
	clientId: string;
	clientSecret: string;
}

/**
 * Registers a client with twinfield-connect (`POST /register`, RFC 7591). Do this once per application or
 * site, not per user, and pass the result to {@link OAuthClient.connect}.
 *
 * Throws {@link OAuthError} when twinfield-connect refuses the registration, e.g. `invalid_redirect_uri`.
 */
export async function registerConnectClient(options: ConnectClientRegistrationOptions): Promise<ConnectClient> {
	if (options.clientName === '' || options.redirectUris.length === 0) {
		throw new TypeError('A client name and at least one redirect URI are required.');
	}

	const fetcher = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
	const base = (options.baseUrl ?? TWINFIELD_CONNECT_URL).replace(/\/+$/, '');
	const response = await fetcher(`${base}/register`, {
		method: 'POST',
		headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
		body: JSON.stringify({ client_name: options.clientName, redirect_uris: options.redirectUris }),
		signal: options.signal ?? null,
	});
	const body = (await readJson(response)) as Record<string, unknown> | null;

	if (
		typeof body?.client_id !== 'string' ||
		body.client_id === '' ||
		typeof body.client_secret !== 'string' ||
		body.client_secret === ''
	) {
		throw new UnexpectedResponseError('twinfield-connect did not return a client ID and secret.');
	}

	return { clientId: body.client_id, clientSecret: body.client_secret };
}
