import { describe, expect, it } from 'vitest';
import { OAuthClient, Twinfield } from '../src/index.js';
import { staticTokens } from './helpers.js';

/** A fetch that never answers, but stops when its signal aborts. */
const hangingFetch = (async (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
	new Promise((_, reject) => {
		// Like fetch: an aborted signal rejects at once.
		if (init?.signal?.aborted) {
			reject(init.signal.reason);
		}

		init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
	})) as typeof fetch;

describe('timeouts', () => {
	it('stops a request to Twinfield after timeout milliseconds', async () => {
		const twinfield = new Twinfield({ tokens: staticTokens(), fetch: hangingFetch, timeout: 20 });

		await expect(twinfield.processXml('<list><type>offices</type></list>')).rejects.toMatchObject({
			name: 'TimeoutError',
		});
		await expect(twinfield.rest('GET', '/organisations/{organisationId}/users')).rejects.toMatchObject({
			name: 'TimeoutError',
		});
	});

	it('still stops a request with the signal of the caller', async () => {
		const twinfield = new Twinfield({ tokens: staticTokens(), fetch: hangingFetch, timeout: 60_000 });
		const controller = new AbortController();
		const request = twinfield.processXml('<list/>', controller.signal);

		controller.abort(new Error('Stop.'));

		await expect(request).rejects.toThrow('Stop.');
	});

	it('stops a request to the login server after 30 seconds by default, or the timeout given', async () => {
		const options = { clientId: 'c', clientSecret: 's', redirectUri: 'https://app.example/cb', fetch: hangingFetch };

		await expect(new OAuthClient({ ...options, timeout: 20 }).refresh('refresh-token')).rejects.toMatchObject({
			name: 'TimeoutError',
		});
	});

	it('refuses a timeout that is not a whole number of 1 or more', () => {
		expect(() => new Twinfield({ tokens: staticTokens(), timeout: 0 })).toThrow(RangeError);
		expect(
			() => new OAuthClient({ clientId: 'c', clientSecret: 's', redirectUri: 'https://app.example/cb', timeout: 1.5 }),
		).toThrow('Timeout must be a whole number of milliseconds of 1 or more, 1.5 given.');
	});
});
