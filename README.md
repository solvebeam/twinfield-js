# @solvebeam/twinfield

Modern JavaScript SDK for the Twinfield API, built on web standards.

A port of [solvebeam/twinfield-php](https://github.com/solvebeam/twinfield-php) to TypeScript. It needs only
`fetch`, `URL`, `TextEncoder` and Web Crypto, so the same code runs on Cloudflare Workers, Node.js 20+, Bun and
Deno. It has no SOAP library: envelopes are built by small typed functions and sent with `fetch`, and responses
are parsed with [fast-xml-parser](https://github.com/NaturalIntelligence/fast-xml-parser), the only runtime
dependency.

> **Status: early.** This first version covers authentication and listing offices. See [PORTING.md](PORTING.md)
> for what is ported and what is still to come.

## Install

```sh
npm install @solvebeam/twinfield
```

ESM only, TypeScript types included.

## Supported runtimes

| Runtime            | Version                                                     |
| ------------------ | ----------------------------------------------------------- |
| Cloudflare Workers | no `nodejs_compat` needed                                   |
| Node.js            | 20 or newer                                                 |
| Bun                | 1.x                                                         |
| Deno               | 2.x                                                         |
| Browsers           | technically yes, but never put a client secret in a browser |

## Log in (OAuth 2.0)

Twinfield uses OpenID Connect at Wolters Kluwer Identity. You can log in in two ways:

- **With your own Twinfield client**: `new OAuthClient(…)`. You need a client ID and secret from Twinfield.
- **Through [twinfield-connect](https://connect.twinfield.solvebeam.com)**: `OAuthClient.connect(…)`. This is the
  OAuth proxy of SolveBeam for apps without their own Twinfield client. Register a client with
  `POST https://connect.twinfield.solvebeam.com/register`. The proxy uses PKCE, which the SDK handles for you. API
  calls go straight to Twinfield; the proxy only issues tokens.

Both work the same from here on.

```ts
import { OAuthClient } from '@solvebeam/twinfield';

const oauth = OAuthClient.connect({ clientId, clientSecret, redirectUri: 'https://app.example/callback' });
// or: new OAuthClient({ clientId, clientSecret, redirectUri })

// 1. Send the user to Twinfield. Store state and codeVerifier, e.g. in an HttpOnly cookie.
const { url, state, codeVerifier } = await oauth.createAuthorizationUrl();

// 2. On the callback: check the state, then exchange the code (valid for 5 minutes).
const tokens = await oauth.exchangeCode(code, { codeVerifier });
// tokens.accessToken (one hour), tokens.refreshToken: store the refresh token.

// 3. Optional: who logged in, and which cluster serves the organisation.
const { organisation, userCode, clusterUrl } = await oauth.validateAccessToken(tokens.accessToken);
```

`createAuthorizationUrl()` asks for the identity scopes by default:
`openid twf.user twf.organisation twf.organisationUser offline_access`. The REST API also needs REST scopes
(`Scope.ReadBudgets` and others); pass them together with `IDENTITY_SCOPES`.

## List offices

A `Twinfield` client gets its access tokens from an `AccessTokenProvider`. Use `RefreshTokenProvider` with the
stored refresh token. It refreshes the access token when it is about to expire and validates each new token once
to find the cluster URL. Concurrent calls share one refresh.

```ts
import { RefreshTokenProvider, Twinfield } from '@solvebeam/twinfield';

const twinfield = new Twinfield({
	tokens: new RefreshTokenProvider({
		oauth,
		refreshToken,
		// Twinfield may rotate the refresh token: store the new one.
		onRefreshToken: (newRefreshToken) => save(newRefreshToken),
	}),
});

for (const office of await twinfield.offices.list()) {
	console.log(office.code, office.name, office.companyId, office.country);
}

// Search, page by page or as an async iterator:
const page = await twinfield.offices.search('10*').inCode().limit(25).get(); // { totalRows, items }
for await (const office of twinfield.offices.search('*Holding*').inName()) {
	console.log(office.code);
}
```

### Token cache

Pass a `cache` to share access tokens between requests, isolates or processes. Any store with an async `get` and
`set` works, for example Cloudflare KV:

```ts
const cache: TokenCache = {
	get: (key) => env.KV.get(key, 'json'),
	set: (key, session, expiresAt) =>
		env.KV.put(key, JSON.stringify(session), { expiration: Math.floor(expiresAt / 1000) }),
};
```

Cache keys are `twinfield.access_token.<SHA-256 of the refresh token>`.

### Your own token source

`AccessTokenProvider` is a one-method interface. Implement it to get tokens from anywhere else.
`StaticAccessTokenProvider` wraps a fixed token, which is useful for scripts and tests:

```ts
const tokens = StaticAccessTokenProvider.fromValidation(accessToken, await oauth.validateAccessToken(accessToken));
```

## Errors

Every error extends `TwinfieldError`:

| Error                      | When                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------- |
| `OAuthError`               | The identity provider refused a request. `error === 'invalid_grant'` means the user has to log in again. |
| `AccessDeniedError`        | HTTP 401 or 403 from a web service, e.g. an invalid token. `wwwAuthenticate` holds the challenge.        |
| `RateLimitExceededError`   | HTTP 429. Has `retryAfterSeconds`, `rateLimit` and `concurrencyLimitExceeded`.                           |
| `SoapFaultError`           | A SOAP fault.                                                                                            |
| `ClassicServiceFaultError` | A SOAP fault with `errorCode` (see `ErrorCode`), `errorMessage` and `source`.                            |
| `CommandQueryFaultError`   | A SOAP fault with `type`, `errorCode` and `errorMessage`.                                                |
| `FinderError`              | A Finder search returned error messages (`messages`).                                                    |
| `UnexpectedResponseError`  | Twinfield sent something the SDK cannot read.                                                            |

`twinfield.lastRateLimit` holds the `X-RateLimit-*` headers of the last response.

## Custom `fetch`

`OAuthClient` and `Twinfield` take a `fetch` option, for logging, retries, proxies or tests.

## Examples

- [`examples/cloudflare-worker`](examples/cloudflare-worker): log in, store the refresh token in KV, and list
  the offices.
- [`examples/node`](examples/node): log in from the command line, then list the offices.

## Development

```sh
npm install
npm run lint        # Biome
npm run typecheck
npm test            # Vitest, with a mocked fetch and XML fixtures
npm run build
npm run smoke       # runs the build; also: bun scripts/smoke.mjs, deno run scripts/smoke.mjs
```

## License

MIT
