/**
 * The rate-limit headers of a Twinfield response. A value is `undefined` when the header is missing
 * or not a whole number.
 */
export interface RateLimit {
	/** `X-RateLimit-Limit` */
	readonly limit: number | undefined;
	/** `X-RateLimit-Remaining` */
	readonly remaining: number | undefined;
	/** `X-RateLimit-ClientId-Limit` */
	readonly clientIdLimit: number | undefined;
	/** `X-RateLimit-ClientId-Remaining` */
	readonly clientIdRemaining: number | undefined;
	/** `X-RateLimit-Credited`: 1 for a query, 3 for anything else. */
	readonly credited: number | undefined;
}

export function rateLimitFromHeaders(headers: Headers): RateLimit {
	return {
		limit: intHeader(headers, 'X-RateLimit-Limit'),
		remaining: intHeader(headers, 'X-RateLimit-Remaining'),
		clientIdLimit: intHeader(headers, 'X-RateLimit-ClientId-Limit'),
		clientIdRemaining: intHeader(headers, 'X-RateLimit-ClientId-Remaining'),
		credited: intHeader(headers, 'X-RateLimit-Credited'),
	};
}

/** Whether any of the rate-limit headers was present. */
export function isRateLimitKnown(rateLimit: RateLimit): boolean {
	return Object.values(rateLimit).some((value) => value !== undefined);
}

/**
 * `Retry-After` in seconds: a number of seconds, or an HTTP date such as `Wed, 10 Dec 2026 12:00:30 GMT` (0 when it
 * has passed). `undefined` without the header or for another value.
 */
export function retryAfterSeconds(headers: Headers, now: number = Date.now()): number | undefined {
	const seconds = intHeader(headers, 'Retry-After');

	if (seconds !== undefined) {
		return seconds;
	}

	const value = headers.get('Retry-After')?.trim() ?? '';
	// Only the HTTP date format, not anything Date.parse() happens to accept.
	const date = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(value)
		? Date.parse(value)
		: Number.NaN;

	return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - now) / 1000));
}

export function intHeader(headers: Headers, name: string): number | undefined {
	const value = headers.get(name)?.trim() ?? '';

	return /^\d+$/.test(value) ? Number(value) : undefined;
}
