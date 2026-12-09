import { TwinfieldError } from '../errors.js';

/**
 * The REST API refused a request, e.g. HTTP 409 or 500. The subclasses cover the common cases: `NotFoundError`
 * (404), `VersionConflictError` (412) and `ValidationError` (400, 422). HTTP 401/403 throw `AccessDeniedError` and
 * HTTP 429 `RateLimitExceededError`, like the SOAP services.
 */
export class RestError extends TwinfieldError {
	override name = 'RestError';

	/** The HTTP status, e.g. `422`. */
	readonly status: number;
	/** The response body as Twinfield sent it, often JSON with the reason. */
	readonly body: string;

	constructor(message: string, status: number, body: string) {
		super(message);
		this.status = status;
		this.body = body;
	}

	/** An error for a refused request, with the reason from the body. */
	static fromResponse(
		this: new (
			message: string,
			status: number,
			body: string,
		) => RestError,
		status: number,
		statusText: string,
		body: string,
		method: string,
		path: string,
	): RestError {
		const why = reason(body);
		// HTTP/2 responses have no status text.
		const message = `Twinfield refused ${method} ${path} (HTTP ${`${status} ${statusText}`.trim()})${why === null ? '.' : `: ${why}`}`;

		return new this(message, status, body);
	}
}

/** HTTP 404: the resource (budget, spreading template, …) does not exist in the company. */
export class NotFoundError extends RestError {
	override name = 'NotFoundError';
}

/** HTTP 400 or 422: invalid parameters or data, e.g. a code that is already in use. */
export class ValidationError extends RestError {
	override name = 'ValidationError';
}

/** HTTP 412: the resource changed since you read it. Read it again and redo the change. */
export class VersionConflictError extends RestError {
	override name = 'VersionConflictError';
}

const MESSAGE_KEYS = ['message', 'error', 'title', 'detail'];

/**
 * The reason of an error body. The REST API sends a JSON string (`"Requested resource was not found"`), or an
 * object with a message per parameter (`{"orderBy": "The value 'x' is not valid for OrderBy."}`); other bodies are
 * shortened. `null` for an empty body.
 */
function reason(body: string): string | null {
	if (body.trim() === '') {
		return null;
	}

	let data: unknown;

	try {
		data = JSON.parse(body) as unknown;
	} catch {
		const text = body
			.replace(/<[^>]*>/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();

		return text === '' ? null : shorten(text);
	}

	if (typeof data === 'string') {
		return data === '' ? null : data;
	}

	const messages: string[] = [];
	const collect = (value: unknown, key: string | number): void => {
		if (typeof value === 'string' && value !== '') {
			const isParameter = typeof key === 'string' && !MESSAGE_KEYS.includes(key.toLowerCase());

			messages.push(isParameter ? `${key}: ${value}` : value);
		} else if (Array.isArray(value)) {
			value.forEach((item, index) => {
				collect(item, index);
			});
		} else if (typeof value === 'object' && value !== null) {
			for (const [name, item] of Object.entries(value)) {
				collect(item, name);
			}
		}
	};

	collect(data, 0);

	return messages.length === 0 ? shorten(body) : [...new Set(messages)].join(' ');
}

function shorten(text: string): string {
	return text.length > 300 ? `${text.slice(0, 299)}…` : text;
}
