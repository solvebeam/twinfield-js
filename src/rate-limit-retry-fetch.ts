import { retryAfterSeconds } from './soap/rate-limit.js';

export interface RateLimitRetryOptions {
	/** How often a request is sent at most, the first time included. Default 5. */
	readonly maxAttempts?: number;
	/** How long one request waits at most, all its waits together. A wait that no longer fits is not started. Default 120. */
	readonly maxWaitSeconds?: number;
	/** Waits the given number of seconds; rejects when the signal aborts. Default: a timer. For tests. */
	readonly sleep?: (seconds: number, signal: AbortSignal | undefined) => Promise<void>;
	/** A number from 0 to 1 for the jitter. Default `Math.random`. For tests. */
	readonly random?: () => number;
}

/**
 * A `fetch` that waits and sends a request again when Twinfield answers HTTP 429 Too Many Requests, with the
 * exponential backoff Twinfield recommends: the first wait is `Retry-After` (seconds or an HTTP date; 1 second without
 * it, as for the concurrency limit) and every next wait is doubled. Up to 10% is added at random, so clients that hit
 * the limit together do not all come back at the same moment.
 *
 * ```ts
 * const twinfield = new Twinfield({ tokens, fetch: rateLimitRetryFetch() });
 * const patient = new Twinfield({ tokens, fetch: rateLimitRetryFetch(myFetch, { maxAttempts: 8, maxWaitSeconds: 600 }) });
 * ```
 *
 * Sending again is safe for every request, also one that creates or updates something: Twinfield does not process a
 * request it answers with 429. Other responses and network errors are never retried. A request with a stream as
 * body is not sent again, as a stream can be read once.
 *
 * When the attempts or the waiting time run out, the 429 response is returned as it is, so the SDK throws its
 * `RateLimitExceededError`. Aborting the signal of the request stops the wait.
 *
 * @param fetcher Defaults to the global `fetch`.
 * @throws RangeError For less than 1 attempt or a negative maximum wait.
 * @see https://developers.twinfield.com/documentation/getting-started/fair-use-policy#rate-limits
 */
export function rateLimitRetryFetch(fetcher?: typeof fetch, options: RateLimitRetryOptions = {}): typeof fetch {
	const send = fetcher ?? ((input, init) => globalThis.fetch(input, init));
	const maxAttempts = options.maxAttempts ?? 5;
	const maxWaitSeconds = options.maxWaitSeconds ?? 120;
	const sleep = options.sleep ?? wait;
	const random = options.random ?? Math.random;

	if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
		throw new RangeError(`The maximum number of attempts must be at least 1, ${maxAttempts} given.`);
	}

	if (!Number.isFinite(maxWaitSeconds) || maxWaitSeconds < 0) {
		throw new RangeError(`The maximum wait must be 0 seconds or more, ${maxWaitSeconds} given.`);
	}

	return async (input, init) => {
		const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined) ?? undefined;
		// A stream can be read once; strings, FormData and the like can be sent again.
		const resendable = !(init?.body instanceof ReadableStream);
		let waited = 0;
		let factor = 1;

		for (let attempt = 1; ; attempt++) {
			// A Request object is cloned, so its body is still unread for the next attempt.
			const response = await send(input instanceof Request ? input.clone() : input, init);

			if (response.status !== 429 || attempt === maxAttempts || !resendable) {
				return response;
			}

			const backoff = (retryAfterSeconds(response.headers) ?? 1) * factor;

			if (waited + backoff > maxWaitSeconds) {
				return response;
			}

			// Never less than Retry-After, and the jitter stays within the maximum wait; milliseconds are enough.
			const seconds = Math.min(Math.round(backoff * (1 + 0.1 * random()) * 1000) / 1000, maxWaitSeconds - waited);

			// Free the connection: the body of the 429 is not needed.
			await response.body?.cancel();
			await sleep(seconds, signal);
			waited += seconds;
			factor *= 2;
		}
	};
}

function wait(seconds: number, signal: AbortSignal | undefined): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(signal.reason);

			return;
		}

		const abort = (): void => {
			clearTimeout(timer);
			reject(signal?.reason);
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', abort);
			resolve();
		}, seconds * 1000);

		signal?.addEventListener('abort', abort, { once: true });
	});
}
