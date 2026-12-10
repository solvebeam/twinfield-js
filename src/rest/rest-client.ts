import { UnexpectedResponseError } from '../errors.js';
import { isGuid } from '../guid.js';
import { AccessDeniedError, RateLimitExceededError } from '../soap/errors.js';
import { isRateLimitKnown, type RateLimit, rateLimitFromHeaders, retryAfterSeconds } from '../soap/rate-limit.js';
import { JsonReader } from './json-reader.js';
import { NotFoundError, RestError, ValidationError, VersionConflictError } from './rest-errors.js';

/** A successful (2xx or 3xx) response of the REST API. */
export class RestResponse {
	readonly status: number;
	readonly headers: Headers;
	readonly #bytes: Uint8Array;

	constructor(status: number, headers: Headers, bytes: Uint8Array) {
		this.status = status;
		this.headers = headers;
		this.#bytes = bytes;
	}

	/** The body as bytes, e.g. an exported XLSX file. */
	bytes(): Uint8Array {
		return this.#bytes;
	}

	text(): string {
		return new TextDecoder().decode(this.#bytes);
	}

	/** The body as JSON object. @throws UnexpectedResponseError When it is not one. */
	json(): JsonReader {
		return JsonReader.parse(this.text());
	}

	/** The body as JSON array of objects. @throws UnexpectedResponseError When it is not one. */
	jsonList(): JsonReader[] {
		return JsonReader.parseList(this.text());
	}
}

export interface RestRequest {
	readonly method: string;
	/** The full URL, with the query string. */
	readonly url: string;
	readonly accessToken: string;
	readonly headers?: Readonly<Record<string, string>> | undefined;
	/** JSON as a string (sent as `application/json`), or form data, e.g. a file upload. */
	readonly body?: string | FormData | undefined;
	/** The path for error messages, e.g. `/budgeting/budgets`. */
	readonly path: string;
	readonly signal?: AbortSignal | undefined;
	/**
	 * `manual` to get a redirect instead of following it. A browser then gives status 0 (an opaque redirect), other
	 * runtimes the 3xx response.
	 */
	readonly redirect?: RequestRedirect | undefined;
}

export interface RestClientOptions {
	fetch?: typeof fetch | undefined;
	/** Called with the rate-limit headers of every response that has them, also before an error is thrown. */
	onRateLimit?: ((rateLimit: RateLimit) => void) | undefined;
}

/** Sends requests to the REST API (`{cluster}/Api/…`) and turns refusals into typed errors. */
export class RestClient {
	readonly #fetch: typeof fetch;
	readonly #onRateLimit: ((rateLimit: RateLimit) => void) | undefined;

	constructor(options: RestClientOptions = {}) {
		this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
		this.#onRateLimit = options.onRateLimit;
	}

	/**
	 * @throws AccessDeniedError HTTP 401 or 403: an invalid token, a missing scope (e.g. `readBudgets`), or a role
	 *   without access.
	 * @throws RateLimitExceededError HTTP 429.
	 * @throws NotFoundError HTTP 404.
	 * @throws VersionConflictError HTTP 412.
	 * @throws ValidationError HTTP 400 or 422.
	 * @throws RestError Any other 4xx or 5xx.
	 */
	async send(request: RestRequest): Promise<RestResponse> {
		const headers: Record<string, string> = {
			Authorization: `Bearer ${request.accessToken}`,
			Accept: 'application/json',
		};

		// FormData sets its own multipart Content-Type with the boundary.
		if (typeof request.body === 'string') {
			headers['Content-Type'] = 'application/json';
		}

		const response = await this.#fetch(request.url, {
			method: request.method,
			headers: { ...headers, ...request.headers },
			body: request.body ?? null,
			signal: request.signal ?? null,
			...(request.redirect === undefined ? {} : { redirect: request.redirect }),
		});
		const rateLimit = rateLimitFromHeaders(response.headers);

		// Before anything is thrown: a refused request costs API credits too.
		if (isRateLimitKnown(rateLimit)) {
			this.#onRateLimit?.(rateLimit);
		}

		const bytes = new Uint8Array(await response.arrayBuffer());

		if (response.status < 400) {
			return new RestResponse(response.status, response.headers, bytes);
		}

		const body = new TextDecoder().decode(bytes);

		if (response.status === 429) {
			throw new RateLimitExceededError(
				retryAfterSeconds(response.headers),
				rateLimit,
				/concurrency limit exceeded/i.test(body),
			);
		}

		if (response.status === 401 || response.status === 403) {
			throw new AccessDeniedError(
				response.status,
				response.statusText,
				response.headers.get('WWW-Authenticate') ?? undefined,
				`${request.method} ${request.path}: request the scope of the operation at login (see the Swagger ` +
					'description, e.g. readBudgets) and check the role of the user.',
			);
		}

		const type =
			response.status === 404
				? NotFoundError
				: response.status === 412
					? VersionConflictError
					: response.status === 400 || response.status === 422
						? ValidationError
						: RestError;

		throw type.fromResponse(response.status, response.statusText, body, request.method, request.path);
	}
}

/** The GUID at the end of the `Location` of a created resource, in lower case. */
export function idFromLocation(response: RestResponse, what: string): string {
	const location = response.headers.get('Location') ?? '';
	const id = /\/([^/?]+)\/?(?:\?.*)?$/.exec(location)?.[1];

	if (id === undefined || !isGuid(id)) {
		throw new UnexpectedResponseError(
			`Twinfield created the ${what} (HTTP ${response.status}) without its GUID in Location: "${location}".`,
		);
	}

	return id.toLowerCase();
}
