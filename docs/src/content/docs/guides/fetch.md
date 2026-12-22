---
title: Custom fetch and timeouts
description: Pass your own fetch to the Twinfield JavaScript SDK for logging, retries, a proxy or tests, and set timeouts.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Custom fetch and timeouts for the Twinfield API'
---

`OAuthClient`, `Twinfield` and `registerConnectClient()` take a `fetch` option. Every request of the SDK goes through
it, so you can log, retry, send through a proxy or answer from a test.

```ts
const logging: typeof fetch = async (input, init) => {
	const started = Date.now();
	const response = await fetch(input, init);

	console.log(init?.method ?? 'GET', String(input), response.status, `${Date.now() - started} ms`);

	return response;
};

const twinfield = new Twinfield({ tokens, fetch: logging });
```

A request body may hold an access token or personal data: log it with care.

## Retrying on rate limits

```ts
import { rateLimitRetryFetch, Twinfield } from '@solvebeam/twinfield';

const twinfield = new Twinfield({ tokens, fetch: rateLimitRetryFetch() });
const patient = new Twinfield({ tokens, fetch: rateLimitRetryFetch(logging, { maxAttempts: 8, maxWaitSeconds: 600 }) });
```

`rateLimitRetryFetch()` wraps a `fetch` (default the global one). On HTTP 429 it waits and sends the request again,
with the backoff Twinfield recommends. See [Rate limits](/guides/rate-limits/#retrying-automatically).

## Timeouts

Requests to the login server (`OAuthClient`) time out after 30 seconds, or the `timeout` you pass, so a token
refresh that hangs does not block every request waiting for it. Requests to Twinfield have no timeout by default,
because a large ProcessXml request can take minutes; pass one in milliseconds:

```ts
const twinfield = new Twinfield({ tokens, timeout: 120_000 });
```

A request that takes longer fails with a `DOMException` named `TimeoutError`.

## Aborting

Most methods take an `AbortSignal` as last argument, e.g. `offices.list(signal)` or
`customers.get('1000', signal)`. It works next to the timeout:

```ts
const controller = new AbortController();
const offices = await twinfield.offices.list(controller.signal);
```
