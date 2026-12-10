import { UnexpectedResponseError } from '../errors.js';

/** The tokens of a token response. */
export interface TokenSet {
	accessToken: string;
	tokenType: string;
	/** When the access token expires, in milliseconds since the epoch. */
	expiresAt: number;
	/**
	 * The refresh token (needs the `offline_access` scope). Twinfield and twinfield-connect only send a new one
	 * when it rotates; {@link OAuthClient.refresh} then keeps the old one, so this is always the one to store.
	 * A twinfield-connect refresh token is an opaque, encrypted string.
	 */
	refreshToken: string | undefined;
	idToken: string | undefined;
}

/** Access tokens of Twinfield last an hour; used when `expires_in` is missing. */
const DEFAULT_EXPIRES_IN = 3600;

export function tokenSetFromResponse(body: unknown, now: number = Date.now()): TokenSet {
	if (typeof body !== 'object' || body === null) {
		throw new UnexpectedResponseError('The token response is not a JSON object.');
	}

	const data = body as Record<string, unknown>;

	if (typeof data.access_token !== 'string' || data.access_token === '') {
		throw new UnexpectedResponseError('The token response has no access_token.');
	}

	const expiresIn = Number(data.expires_in ?? DEFAULT_EXPIRES_IN);

	return {
		accessToken: data.access_token,
		tokenType: typeof data.token_type === 'string' ? data.token_type : 'Bearer',
		// An empty, negative or zero `expires_in` would make every call refresh the token again.
		expiresAt: now + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : DEFAULT_EXPIRES_IN) * 1000,
		refreshToken: typeof data.refresh_token === 'string' && data.refresh_token !== '' ? data.refresh_token : undefined,
		idToken: typeof data.id_token === 'string' ? data.id_token : undefined,
	};
}
