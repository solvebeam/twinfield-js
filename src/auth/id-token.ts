import { OAuthError } from './oauth-error.js';

/**
 * The claims of an ID token (a JWT), e.g. `sub`, `nonce` or `exp`.
 *
 * Reads the payload without checking the signature. That is fine for a token the client received itself from the
 * token endpoint over TLS (OpenID Connect Core 3.1.3.7); do not trust claims of a token from anywhere else this way.
 *
 * @throws OAuthError (`invalid_id_token`) When it is not a JWT with a JSON object as payload.
 */
export function idTokenClaims(idToken: string): Record<string, unknown> {
	const payload = idToken.split('.')[1];
	let claims: unknown;

	try {
		if (payload === undefined || !/^[A-Za-z0-9_-]+$/.test(payload)) {
			throw new TypeError('No payload.');
		}

		const binary = atob(payload.replaceAll('-', '+').replaceAll('_', '/'));

		claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0))));
	} catch {
		claims = undefined;
	}

	if (typeof claims !== 'object' || claims === null || Array.isArray(claims)) {
		throw new OAuthError('The ID token is not a JWT with a JSON payload.', 'invalid_id_token');
	}

	return claims as Record<string, unknown>;
}

/**
 * @internal Checks that the ID token has the `nonce` of the authorization request, against replayed tokens.
 *
 * @throws OAuthError (`invalid_id_token`) Without ID token, or with another or no nonce.
 */
export function checkNonce(idToken: string | undefined, nonce: string): void {
	if (idToken === undefined) {
		throw new OAuthError(
			'The token response has no ID token to check the nonce of: request the openid scope.',
			'invalid_id_token',
		);
	}

	if (idTokenClaims(idToken).nonce !== nonce) {
		throw new OAuthError(
			'The nonce of the ID token is not the nonce of the authorization request.',
			'invalid_id_token',
		);
	}
}
