import { TwinfieldError } from '../errors.js';

/**
 * The identity provider (Twinfield or twinfield-connect) refused a request, e.g. `invalid_grant`
 * for an expired or revoked refresh token: the user has to log in again.
 */
export class OAuthError extends TwinfieldError {
	override name = 'OAuthError';

	/** The OAuth `error` code, e.g. `invalid_grant`, `invalid_client` or `token_missing`. */
	readonly error: string;
	readonly errorDescription: string | undefined;
	/** HTTP status of the response, `undefined` when the request was not sent. */
	readonly status: number | undefined;

	constructor(
		message: string,
		error: string,
		errorDescription: string | undefined = undefined,
		status: number | undefined = undefined,
	) {
		super(message);
		this.error = error;
		this.errorDescription = errorDescription;
		this.status = status;
	}

	/** Builds the error from an error response; the message is `error_description`, `message` or `error`. */
	static fromResponse(response: Response, body: unknown): OAuthError {
		const data = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
		const error = nonEmptyString(data.error) ?? 'http_error';
		const description = nonEmptyString(data.error_description);
		const message =
			description ??
			nonEmptyString(data.message) ??
			nonEmptyString(data.error) ??
			`HTTP ${`${response.status} ${response.statusText}`.trim()}`;

		return new OAuthError(message, error, description, response.status);
	}
}

function nonEmptyString(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}
