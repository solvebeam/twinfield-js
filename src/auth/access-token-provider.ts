import type { Organisation } from '../organisation.js';

/** Everything needed to call Twinfield: a valid access token and where to send it. */
export interface Session {
	accessToken: string;
	/** When the access token expires, in milliseconds since the epoch. */
	expiresAt: number;
	/** `twf.clusterUrl` without trailing slash, e.g. `https://api.accounting.twinfield.com`. */
	clusterUrl: string;
	/** `twf.organisationUserCode` */
	userCode: string;
	organisation: Organisation;
}

/**
 * The source of access tokens. {@link Twinfield} calls `getSession()` before every request, so implementations
 * should cache and only refresh when needed. Implement it yourself to get tokens from elsewhere, e.g. a token
 * service that already holds the user's session.
 */
export interface AccessTokenProvider {
	getSession(signal?: AbortSignal): Promise<Session>;
	/**
	 * Twinfield refused the access token of `session` before it expired, e.g. because it was revoked: forget it, so
	 * the next `getSession()` gets a new one. {@link Twinfield} then tries the request once more. Leave it out when
	 * the provider cannot get another token.
	 */
	invalidate?(session: Session): void | Promise<void>;
}
