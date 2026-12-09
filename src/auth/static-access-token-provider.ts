import type { AccessTokenProvider, Session } from './access-token-provider.js';
import type { AccessTokenValidation } from './access-token-validation.js';

/** A fixed access token, e.g. for scripts and tests. It is never refreshed. */
export class StaticAccessTokenProvider implements AccessTokenProvider {
	readonly #session: Session;

	constructor(session: Session) {
		for (const field of ['accessToken', 'clusterUrl', 'userCode'] as const) {
			if (session[field] === '') {
				throw new TypeError(`The ${field} of a static access token cannot be empty.`);
			}
		}

		this.#session = { ...session, clusterUrl: session.clusterUrl.replace(/\/+$/, '') };
	}

	/** Builds the provider from an access token and its {@link OAuthClient.validateAccessToken} result. */
	static fromValidation(accessToken: string, validation: AccessTokenValidation): StaticAccessTokenProvider {
		return new StaticAccessTokenProvider({
			accessToken,
			expiresAt: validation.expiresAt,
			clusterUrl: validation.clusterUrl,
			userCode: validation.userCode,
			organisation: validation.organisation,
		});
	}

	async getSession(): Promise<Session> {
		return this.#session;
	}
}
