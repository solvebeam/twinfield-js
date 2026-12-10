import { UnexpectedResponseError } from '../errors.js';

/**
 * The user of an access token, from Twinfield's `userinfo` endpoint. The claims come from the scopes `openid`,
 * `twf.organisationUser` and `twf.organisation`.
 */
export interface UserInfo {
	/** `sub`: the ID of the user at Twinfield. */
	subject: string;
	/** `twf.organisationUserCode`, e.g. `JDOE`. */
	userCode: string;
	/** `twf.organisationId`: the GUID of the organisation. */
	organisationId: string;
	/** All claims of the response, e.g. `twf.organisationCode` or `email` when Twinfield sends them. */
	claims: Readonly<Record<string, unknown>>;
}

/** @internal */
export function userInfoFromResponse(body: unknown): UserInfo {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		throw new UnexpectedResponseError('The user info response is not a JSON object.');
	}

	const claims = body as Record<string, unknown>;

	return {
		subject: claim(claims, 'sub'),
		userCode: claim(claims, 'twf.organisationUserCode'),
		organisationId: claim(claims, 'twf.organisationId'),
		claims: { ...claims },
	};
}

function claim(claims: Record<string, unknown>, name: string): string {
	const value = claims[name];

	if (typeof value !== 'string' || value === '') {
		throw new UnexpectedResponseError(
			`The user info has no ${name} claim: request the scopes twf.organisationUser and twf.organisation at login.`,
		);
	}

	return value;
}
