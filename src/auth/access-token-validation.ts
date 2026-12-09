import { UnexpectedResponseError } from '../errors.js';
import type { Organisation } from '../organisation.js';

/**
 * The response of Twinfield's `accesstokenvalidation` endpoint: who the token belongs to and which
 * cluster serves the organisation. This is the only place the cluster URL comes from.
 */
export interface AccessTokenValidation {
	/** When the access token expires (`exp`), in milliseconds since the epoch. */
	expiresAt: number;
	organisation: Organisation;
	/** `twf.organisationUserCode` */
	userCode: string;
	/** `twf.clusterUrl` without trailing slash, e.g. `https://api.accounting.twinfield.com`. */
	clusterUrl: string;
	scopes: string[];
}

const MISSING_CLAIM = 'request the scopes twf.organisationUser and twf.organisation at login';

export function accessTokenValidationFromResponse(body: unknown): AccessTokenValidation {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) {
		throw new UnexpectedResponseError('The access token validation response is not a JSON object.');
	}

	const data = body as Record<string, unknown>;

	return {
		expiresAt: expiry(data.exp) * 1000,
		organisation: {
			id: requiredClaim(data, 'twf.organisationId'),
			code: requiredClaim(data, 'twf.organisationCode'),
		},
		userCode: requiredClaim(data, 'twf.organisationUserCode'),
		clusterUrl: requiredClaim(data, 'twf.clusterUrl').replace(/\/+$/, ''),
		scopes: scopes(data.scope),
	};
}

/** Twinfield sends `exp` as a string: `"exp": "1794165191"`. */
function expiry(value: unknown): number {
	if (typeof value === 'number' && Number.isInteger(value)) {
		return value;
	}

	if (typeof value === 'string' && /^\d+$/.test(value)) {
		return Number(value);
	}

	throw new UnexpectedResponseError('The access token validation response has no valid exp claim.');
}

function scopes(value: unknown): string[] {
	const list = typeof value === 'string' ? value.split(' ').filter((scope) => scope !== '') : value;

	if (!Array.isArray(list) || list.length === 0 || !list.every((scope) => typeof scope === 'string' && scope !== '')) {
		throw new UnexpectedResponseError('The access token validation response has no valid scope claim.');
	}

	return list;
}

function requiredClaim(data: Record<string, unknown>, name: string): string {
	const value = data[name];

	if (typeof value !== 'string' || value.trim() === '') {
		throw new UnexpectedResponseError(`The access token validation response has no ${name} claim: ${MISSING_CLAIM}.`);
	}

	return value.trim();
}
