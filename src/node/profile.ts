import type { Session } from '../auth/access-token-provider.js';
import type { AccessTokenValidation } from '../auth/access-token-validation.js';
import { OAuthClient } from '../auth/oauth-client.js';
import type { TokenSet } from '../auth/token-set.js';
import { CredentialsError } from './errors.js';

/**
 * One Twinfield login in the credentials file: the OAuth client it used, the refresh token, the last access
 * token and who it belongs to. The same format as the PHP `twinfield-cli`, so both read each other's logins.
 *
 * A profile without `connectUrl` uses your own Twinfield client; with one, it logs in through twinfield-connect.
 */
export interface Profile {
	clientId: string;
	clientSecret: string;
	redirectUri: string;
	connectUrl: string | null;
	refreshToken: string;
	organisationId: string;
	organisationCode: string;
	userCode: string;
	clusterUrl: string;
	accessToken: string | null;
	/** When the access token expires, in seconds since the epoch (as in the PHP CLI). */
	expires: number | null;
}

/** Refresh this many seconds before the access token expires. */
const EXPIRY_MARGIN = 60;

export function oauthClientFor(
	profile: Pick<Profile, 'clientId' | 'clientSecret' | 'redirectUri' | 'connectUrl'>,
	fetch?: typeof globalThis.fetch,
): OAuthClient {
	const options = {
		clientId: profile.clientId,
		clientSecret: profile.clientSecret,
		redirectUri: profile.redirectUri,
		fetch,
	};

	return profile.connectUrl === null
		? new OAuthClient(options)
		: OAuthClient.connect({ ...options, baseUrl: profile.connectUrl });
}

export function hasValidAccessToken(profile: Profile, now: number = Date.now()): boolean {
	return profile.accessToken !== null && profile.expires !== null && profile.expires - EXPIRY_MARGIN > now / 1000;
}

/** The profile with new tokens; keeps the refresh token when none came back. */
export function withTokens(
	profile: Omit<Profile, 'accessToken' | 'expires'>,
	tokens: TokenSet,
	validation: AccessTokenValidation,
): Profile {
	return {
		...profile,
		refreshToken: tokens.refreshToken ?? profile.refreshToken,
		organisationId: validation.organisation.id,
		organisationCode: validation.organisation.code,
		userCode: validation.userCode,
		clusterUrl: validation.clusterUrl,
		accessToken: tokens.accessToken,
		expires: Math.floor(Math.min(tokens.expiresAt, validation.expiresAt) / 1000),
	};
}

export function sessionOf(profile: Profile): Session {
	return {
		accessToken: profile.accessToken ?? '',
		expiresAt: (profile.expires ?? 0) * 1000,
		clusterUrl: profile.clusterUrl.replace(/\/+$/, ''),
		userCode: profile.userCode,
		organisation: { id: profile.organisationId, code: profile.organisationCode },
	};
}

export function profileFromJson(data: Record<string, unknown>): Profile {
	const string = (key: string): string => {
		const value = data[key];

		if (typeof value !== 'string' || value === '') {
			throw new CredentialsError(`The credentials file has a profile without "${key}".`);
		}

		return value;
	};

	return {
		clientId: string('client_id'),
		clientSecret: string('client_secret'),
		redirectUri: string('redirect_uri'),
		connectUrl: typeof data.connect_url === 'string' && data.connect_url !== '' ? data.connect_url : null,
		refreshToken: string('refresh_token'),
		organisationId: string('organisation_id'),
		organisationCode: string('organisation_code'),
		userCode: string('user_code'),
		clusterUrl: string('cluster_url'),
		accessToken: typeof data.access_token === 'string' && data.access_token !== '' ? data.access_token : null,
		expires: Number.isInteger(data.expires) ? (data.expires as number) : null,
	};
}

export function profileToJson(profile: Profile): Record<string, string | number | null> {
	return {
		client_id: profile.clientId,
		client_secret: profile.clientSecret,
		redirect_uri: profile.redirectUri,
		connect_url: profile.connectUrl,
		refresh_token: profile.refreshToken,
		organisation_id: profile.organisationId,
		organisation_code: profile.organisationCode,
		user_code: profile.userCode,
		cluster_url: profile.clusterUrl,
		access_token: profile.accessToken,
		expires: profile.expires,
	};
}
