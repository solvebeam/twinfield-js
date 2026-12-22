---
title: Rate limits
description: "Twinfield API rate limits: credits per minute, concurrent requests, and how to read the headers and retry after a 429 in JavaScript."
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield API rate limits in JavaScript: HTTP 429'
---

Twinfield limits how many requests an integration may send per minute (the rate limit) and how many it may send at the same time (the concurrency limit). Over a limit, Twinfield answers HTTP 429 Too Many Requests and does not process the request. This page follows [Fair Use Policy and Limitations](https://developers.twinfield.com/documentation/getting-started/fair-use-policy#rate-limits) on the Twinfield developer portal, read on 9 November 2026. The developer portal is leading: the limits can change.

## Rate limit: API credits

Every request costs API credits: a query request costs 1 credit, any other request 3 credits. Twinfield counts the credits in four buckets, and the first bucket that runs out stops your requests:

| Bucket | API credits per minute |
|---|---|
| Per IP address | 1000 |
| Per client ID | 1000 |
| Per organisation | 1000 |
| Per client ID and organisation | 500 |

The limits per client ID are for [certified integrations](https://wktaaeu.my.site.com/nlcommunity/s/article/Wat-komt-er-aan-bod-tijdens-de-certificering?language=en_US). A new client ID that is not certified yet gets 5% of them: 50 credits per minute, and 25 per organisation. Twinfield does not raise the limits on request.

### Query requests

Twinfield counts these requests as query requests (1 credit):

| Twinfield | In this SDK |
|---|---|
| HTTP `GET` and `OPTIONS` | reads through the [REST API](/guides/rest-api/), e.g. ledger accounts, VAT code details, fixed assets, sales articles, budgets, the audit trail of matching, and `rest('GET', …)`. The SOAP web services (the rows below) always send `POST`. |
| `/webservices/*.asmx` with a SOAP action that starts with `Get`, `Query`, `Search` or `Load` | the [Finder](/guides/finder/) (`Search`): `search()` of master data, offices, users, … |
| `/webservices/*.svc` with a SOAP action that starts with `Get`, `Query`, `Search` or `Load` | the queries of the Command & Query services, e.g. periods (`Query`) |
| `/webservices/DeletedTransactionsService.svc` | [Deleted transactions](/guides/deleted-transactions/) |
| ProcessXML with the root element `list`, `read`, `columns`, `accountcode` or `accountcodes` | most `get()` and `list()` calls on the [XML web services](/guides/process-xml/); a read that is sent with the root element of the entity itself, such as a dimension type (`<dimensiontype>`), costs 3 credits |

Creating, updating, posting and deleting are other requests (3 credits). So a read costs a third of a write: 1000 reads per minute fit in a bucket, but only 333 writes.

## Concurrency limit

| | Concurrent requests |
|---|---|
| Per client ID | 20 |
| Per client ID and organisation | 10 |

One client ID can, for example, send 5 requests at the same time for each of 4 organisations. Over the limit, the 429 response says `Concurrency limit exceeded.`

## Response headers

Twinfield sends these headers with every response, not only with a 429:

| Header | Meaning |
|---|---|
| `X-RateLimit-Limit` | API credits per minute: the lowest limit of the four buckets |
| `X-RateLimit-Remaining` | API credits left in the current minute: the lowest of the four buckets |
| `X-RateLimit-ClientId-Limit` | API credits per minute for the client ID |
| `X-RateLimit-ClientId-Remaining` | API credits left in the current minute for the client ID. When `X-RateLimit-Remaining` is 0 but this is not, requests for other organisations still work. |
| `X-RateLimit-Credited` | API credits this request cost: shows whether it counted as a query request |

A 429 for the rate limit also has `Retry-After`: the recommended wait in seconds. Twinfield sends no headers for the concurrency limit. The rate limit numbers may not be completely accurate, Twinfield warns, because of its distributed infrastructure.

## With this SDK

On HTTP 429 the SDK throws a `RateLimitExceededError`. It does not retry by itself, so your integration decides how
long to wait, unless you pass `rateLimitRetryFetch()` as `fetch`: see [Retrying automatically](#retrying-automatically).

| Property | Value |
|---|---|
| `concurrencyLimitExceeded` | `true` when the response says `Concurrency limit exceeded.`, otherwise `false` (the rate limit) |
| `retryAfterSeconds` | `Retry-After` in seconds, or `undefined` when Twinfield did not send it as a number |
| `rateLimit` | The `X-RateLimit-…` headers of the 429 response, as a `RateLimit` (see below) |

Twinfield recommends exponential backoff that starts at the `Retry-After` value.

### Retrying automatically

`rateLimitRetryFetch()` wraps a `fetch` (default the global one) and does this backoff for every request of the SDK,
for the SOAP web services and the [REST API](/guides/rest-api/) alike. Pass it to `new Twinfield()`:

```ts
import { rateLimitRetryFetch, Twinfield } from '@solvebeam/twinfield';

const twinfield = new Twinfield({ tokens, fetch: rateLimitRetryFetch() });

// Waits and sends the request again when Twinfield answers 429.
const customer = await twinfield.company('1000').customers.get('1000');
```

On a 429 it waits for `Retry-After` (seconds or an HTTP date) and sends the same request again; every next wait is
doubled, with up to 10% added at random so clients that hit the limit together do not all come back at the same
moment. A 429 for the concurrency limit has no `Retry-After`: there the first wait is 1 second.

| Option | Default | Meaning |
|---|---|---|
| `maxAttempts` | 5 | How often a request is sent at most, the first time included |
| `maxWaitSeconds` | 120 | How long one request waits at most, all its waits together. A wait that no longer fits is not started. |

```ts
// For a web request: give up quickly.
const twinfield = new Twinfield({ tokens, fetch: rateLimitRetryFetch(fetch, { maxAttempts: 2, maxWaitSeconds: 5 }) });
```

- When the attempts or the waiting time run out, the 429 response is returned as it is, so you get the
  `RateLimitExceededError` of the last 429, as without it.
- Sending again is safe, also for a request that creates or updates something: Twinfield does not process a request
  it answers with 429.
- Only a 429 is retried. A network error or an HTTP 5xx is not: there it is not certain that Twinfield did not
  process the request. A request with a stream as body is not sent again, as a stream can be read once.
- Aborting the signal of the request stops the wait.
- The waiting does not block other work, but the API credits are per minute, so `Retry-After` can be most of a
  minute: fine for a background job, long for a web request or a Worker with a time limit.
- `lastRateLimit` shows the response the SDK got in the end, not the 429 responses in between.

### Retrying yourself

To decide per request what happens, e.g. to put a job back in the queue instead of waiting, catch the error. The same
backoff as a function:

```ts
import { RateLimitExceededError } from '@solvebeam/twinfield';

async function withBackoff<T>(request: () => Promise<T>, attempts = 5): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await request();
		} catch (error) {
			if (!(error instanceof RateLimitExceededError) || attempt === attempts) {
				throw error;
			}

			// Start at Retry-After and double the wait on every next attempt.
			// A concurrency limit has no Retry-After: a short wait is enough.
			const seconds = (error.retryAfterSeconds ?? 1) * 2 ** (attempt - 1);
			await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
		}
	}
}

const customer = await withBackoff(() => twinfield.company('1000').customers.get('1000'));
```

### Monitoring your usage

Twinfield advises to monitor the usage of your integration. After every request, `twinfield.lastRateLimit` holds the
`X-RateLimit-…` headers of the most recent API response as a `RateLimit`, or `undefined` before the first request:

| Property | Value |
|---|---|
| `limit` | `X-RateLimit-Limit` |
| `remaining` | `X-RateLimit-Remaining` |
| `clientIdLimit` | `X-RateLimit-ClientId-Limit` |
| `clientIdRemaining` | `X-RateLimit-ClientId-Remaining` |
| `credited` | `X-RateLimit-Credited` |

Each property is a number, or `undefined` when Twinfield did not send the header.

- It covers the XML web services, the Finder, the Command & Query services and the [REST API](/guides/rest-api/).
- It is shared by all clients that come from one `new Twinfield()`: a request through `twinfield.company('1000')`
  shows up in `twinfield.lastRateLimit` too.
- Logging in and refreshing the access token go to the login server, not through the API: they never change it.

With it, an integration can slow down before the limit is reached instead of after a 429. The credits are per minute,
so waiting for the next minute is enough:

```ts
const company = twinfield.company('1000');

for (const code of codes) {
	const customer = await company.customers.get(code);

	// …

	// A write costs 3 credits: keep a margin, also because other processes with the
	// same client ID or organisation use the same buckets.
	const remaining = twinfield.lastRateLimit?.remaining;

	if (remaining !== undefined && remaining < 10) {
		await new Promise((resolve) => setTimeout(resolve, 60_000));
	}
}
```

`credited` shows what the last request cost, so you can check whether Twinfield counted it as a query request. Keep
the [backoff](#retrying-automatically) as well: the numbers may not be completely accurate, and another process can use
the last credits first.

To stay under the limits:

- Save many transactions in one request with `saveMany()` instead of one request per transaction. See
  [Transactions](/guides/transactions/). For electronic bank statements, `createMany()` does the same, and for time
  entries `saveMany()`.
- Keep a shadow database instead of reading the same data again and again: see
  [Keeping a shadow database with transactions](/knowledge-base/shadow-database-with-transactions/).
- Find changed master data of all companies at once: `search().inAllCompanies().modifiedSince(since)` is one request
  for the whole organisation instead of one per company. See
  [Changes in a whole organisation](/guides/finder/#changes-in-a-whole-organisation).
- Send requests one after another per organisation, or limit your workers to at most 10 at the same time per
  organisation.

See also [Errors](/guides/errors/) and, in the knowledge base, [API best practices](/knowledge-base/api-best-practices/).

## Introduction of the limits

Until 1 December 2024 Twinfield did not limit the number of requests of an integration or the number of entities it read. Wolters Kluwer announced the limits by email to integrators on 23 September 2024 ("API-limieten ingaande per 1 december 2024"):

- The reason: strong growth of the API use, mostly creating transactions. Some entities use many resources on the Twinfield servers: transaction lines, invoice lines and dimensions. Web services count as API.
- From 1 December 2024 Twinfield enforces a rate limit and a concurrency limit, with a `429 Too Many Requests` response over the limit. Integrations should respect the limits and not cause these responses often.
- The number of requests per minute is limited to 1000. The email gave each integration its measured peak per minute, so it could check whether it had to change.

The same email announced the end of:

| Feature | Date |
|---|---|
| The root element `general` in ProcessXML and ProcessXMLDocument | 1 September 2024 |
| The `template` field of users | 31 December 2024 |
| `ProcessXmlCompressed` | 31 December 2024 |

The SDK uses none of them: it sends ProcessXML uncompressed with `ProcessXmlString`, and `office.general` is the `general` element inside an `<office>` response, not the root element.

## The community article

The Twinfield community has an older article about the same limits: [Rate limits and concurrency limits](/knowledge-base/rate-limits-and-concurrency-limits/). It differs from the developer portal:

- It counts requests instead of API credits: 1000 query requests or 300 other requests per minute (500 and 120 per client ID and organisation), and a query request that takes more than 1 second counts as an other request.
- Only SOAP actions that start with `Get`, the Finder, and ProcessXML `list` and `read` are query requests.
- It has no `X-RateLimit-ClientId-…` and `X-RateLimit-Credited` headers, but an `X-Concurrency-Limit` header that, according to the developer portal, Twinfield does not send.
- It does not mention the 5% for client IDs that are not certified.
- The limits start on 1 October 2024 instead of 1 December 2024.
