import finder from '@solvebeam/twinfield-fixtures/soap/finder-activities.xml?raw';
import { describe, expect, it, vi } from 'vitest';
import { RateLimitExceededError, rateLimitRetryFetch, Twinfield } from '../src/index.js';
import { mockFetch, staticTokens, xmlResponse } from './helpers.js';

function rateLimited(retryAfter?: number): Response {
	return new Response('Too Many Requests', {
		status: 429,
		headers: retryAfter === undefined ? {} : { 'Retry-After': String(retryAfter) },
	});
}

/** A retrying fetch around a mock, with a sleep that records the waits. */
function retrying(responses: Response[], options: { maxAttempts?: number; maxWaitSeconds?: number } = {}) {
	const { fetch, requests } = mockFetch(...responses);
	const waits: number[] = [];
	const retry = rateLimitRetryFetch(fetch, {
		...options,
		random: () => 0,
		sleep: async (seconds) => {
			waits.push(seconds);
		},
	});

	return { retry, requests, waits };
}

describe('rateLimitRetryFetch', () => {
	it('waits for Retry-After and sends the request again', async () => {
		const { retry, requests, waits } = retrying([rateLimited(2), new Response('ok')]);

		const response = await retry('https://example.twinfield.com/', { method: 'POST', body: '<request/>' });

		expect(response.status).toBe(200);
		expect(waits).toEqual([2]);
		expect(requests.map((request) => request.body)).toEqual(['<request/>', '<request/>']);
	});

	it('sends a Request object again with its body', async () => {
		const { retry, requests } = retrying([rateLimited(1), new Response('ok')]);

		await retry(new Request('https://example.twinfield.com/', { method: 'POST', body: '<request/>' }));

		expect(requests.map((request) => request.body)).toEqual(['<request/>', '<request/>']);
	});

	it('doubles the wait on every next attempt', async () => {
		const { retry, requests, waits } = retrying([rateLimited(2), rateLimited(2), rateLimited(2), new Response('ok')]);

		expect((await retry('https://example.twinfield.com/')).status).toBe(200);
		expect(waits).toEqual([2, 4, 8]);
		expect(requests).toHaveLength(4);
	});

	it('starts at one second without Retry-After', async () => {
		const concurrency = () => new Response('Concurrency limit exceeded.', { status: 429 });
		const { retry, waits } = retrying([concurrency(), concurrency(), concurrency(), new Response('ok')]);

		await retry('https://example.twinfield.com/');

		expect(waits).toEqual([1, 2, 4]);
	});

	it('returns the last 429 after the maximum number of attempts', async () => {
		const { retry, requests, waits } = retrying([rateLimited(1), rateLimited(1), rateLimited(1)], { maxAttempts: 3 });

		expect((await retry('https://example.twinfield.com/')).status).toBe(429);
		expect(waits).toEqual([1, 2]);
		expect(requests).toHaveLength(3);
	});

	it('lets the SDK throw when the attempts run out', async () => {
		const { fetch, requests } = mockFetch(rateLimited(30), rateLimited(30));
		const waits: number[] = [];
		const twinfield = new Twinfield({
			tokens: staticTokens(),
			fetch: rateLimitRetryFetch(fetch, {
				maxAttempts: 2,
				random: () => 0,
				sleep: async (seconds) => void waits.push(seconds),
			}),
		});

		const error = await twinfield
			.company('1000')
			.activities.search()
			.get()
			.catch((caught: unknown) => caught);

		expect(error).toBeInstanceOf(RateLimitExceededError);
		expect((error as RateLimitExceededError).retryAfterSeconds).toBe(30);
		expect(waits).toEqual([30]);
		expect(requests).toHaveLength(2);
	});

	it('lets the SDK go on after a wait', async () => {
		const { fetch } = mockFetch(rateLimited(1), xmlResponse(finder));
		const twinfield = new Twinfield({
			tokens: staticTokens(),
			fetch: rateLimitRetryFetch(fetch, { sleep: async () => {} }),
		});

		const page = await twinfield.company('1000').activities.search().get();

		expect(page.totalRows).toBeGreaterThan(0);
	});

	it('does not start a wait that exceeds the maximum wait', async () => {
		// 30 seconds fit in 80, the next 60 seconds do not.
		const { retry, requests, waits } = retrying([rateLimited(30), rateLimited(30), new Response('ok')], {
			maxWaitSeconds: 80,
		});

		expect((await retry('https://example.twinfield.com/')).status).toBe(429);
		expect(waits).toEqual([30]);
		expect(requests).toHaveLength(2);
	});

	it('does not retry with a maximum wait of zero', async () => {
		const { retry, waits } = retrying([rateLimited(1), new Response('ok')], { maxWaitSeconds: 0 });

		expect((await retry('https://example.twinfield.com/')).status).toBe(429);
		expect(waits).toEqual([]);
	});

	it('does not retry other responses', async () => {
		for (const status of [200, 401, 500, 503]) {
			const { retry, requests, waits } = retrying([new Response(null, { status }), new Response('ok')]);

			expect((await retry('https://example.twinfield.com/')).status).toBe(status);
			expect(requests).toHaveLength(1);
			expect(waits).toEqual([]);
		}
	});

	it('does not send a stream again', async () => {
		const { retry, waits } = retrying([rateLimited(1), new Response('ok')]);
		const body = new ReadableStream({
			start(controller) {
				controller.enqueue(new TextEncoder().encode('<request/>'));
				controller.close();
			},
		});

		const response = await retry('https://example.twinfield.com/', {
			method: 'POST',
			body,
			duplex: 'half',
		} as RequestInit);

		expect(response.status).toBe(429);
		expect(waits).toEqual([]);
	});

	it('uses the global fetch and a real timer by default', async () => {
		vi.useFakeTimers();
		const global = vi.spyOn(globalThis, 'fetch');

		global.mockResolvedValueOnce(rateLimited(2)).mockResolvedValueOnce(new Response('ok'));

		try {
			const pending = rateLimitRetryFetch()('https://example.twinfield.com/');

			// Retry-After plus at most 10% jitter.
			await vi.advanceTimersByTimeAsync(2200);

			expect((await pending).status).toBe(200);
			expect(global).toHaveBeenCalledTimes(2);
		} finally {
			global.mockRestore();
			vi.useRealTimers();
		}
	});

	it('adds up to 10% jitter, within the maximum wait', async () => {
		const waits: number[] = [];
		const { fetch } = mockFetch(rateLimited(10), rateLimited(10), new Response('ok'));
		const retry = rateLimitRetryFetch(fetch, {
			maxWaitSeconds: 32,
			random: () => 1,
			sleep: async (seconds) => void waits.push(seconds),
		});

		expect((await retry('https://example.twinfield.com/')).status).toBe(200);
		// 10 + 10%, then 20 + 10% cut to the 21 seconds that are left.
		expect(waits).toEqual([11, 21]);
	});

	it('reads Retry-After as an HTTP date', async () => {
		const { retry, waits } = retrying([
			new Response('', {
				status: 429,
				headers: { 'Retry-After': new Date(Date.now() + 3_000).toUTCString() },
			}),
			new Response('ok'),
		]);

		await retry('https://example.twinfield.com/');

		expect(waits[0]).toBeGreaterThanOrEqual(2);
		expect(waits[0]).toBeLessThanOrEqual(3);
	});

	it('stops waiting when the signal aborts', async () => {
		const { fetch } = mockFetch(rateLimited(60));
		const controller = new AbortController();
		const pending = rateLimitRetryFetch(fetch)('https://example.twinfield.com/', { signal: controller.signal });

		setTimeout(() => controller.abort(new Error('Stopped')), 10);

		await expect(pending).rejects.toThrow('Stopped');
	});

	it('does not wait when the signal is already aborted', async () => {
		const controller = new AbortController();
		const fetch = vi.fn(async () => {
			controller.abort(new Error('Aborted in between'));

			return rateLimited(60);
		}) as unknown as typeof globalThis.fetch;

		await expect(
			rateLimitRetryFetch(fetch)('https://example.twinfield.com/', { signal: controller.signal }),
		).rejects.toThrow('Aborted in between');
	});

	it('takes the signal of a Request object', async () => {
		const controller = new AbortController();
		const fetch = vi.fn(async () => {
			controller.abort(new Error('Request aborted'));

			return rateLimited(60);
		}) as unknown as typeof globalThis.fetch;

		await expect(
			rateLimitRetryFetch(fetch)(new Request('https://example.twinfield.com/', { signal: controller.signal })),
		).rejects.toThrow('Request aborted');
	});

	it('refuses less than one attempt and a negative maximum wait', () => {
		expect(() => rateLimitRetryFetch(undefined, { maxAttempts: 0 })).toThrow(RangeError);
		expect(() => rateLimitRetryFetch(undefined, { maxAttempts: 1.5 })).toThrow(RangeError);
		expect(() => rateLimitRetryFetch(undefined, { maxWaitSeconds: -1 })).toThrow(RangeError);
	});
});
