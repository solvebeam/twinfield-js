# API design: phase 1 (auth and offices)

## What we learned from the PHP code

- **twinfield-connect is a standard OAuth 2.0 server**, not a separate token API.
  - Endpoints: `/authorize`, `/token`, `/register`, `/.well-known/oauth-authorization-server`.
  - PKCE S256 is required. Client authentication is client_secret_post or Basic.
  - Its token JSON is the same as Twinfield's. Its refresh tokens are opaque, encrypted strings.
  - So direct login and Connect are **one OAuth client with two endpoint presets**.
- **The cluster URL** comes only from Twinfield's `accesstokenvalidation` endpoint (`twf.clusterUrl`), also when
  you log in through Connect.
  - `exp` may be a string.
  - `scope` may be an array or a space-separated string.
- **Offices are listed with the Finder** (`finder.asmx`, `SOAPAction: http://www.twinfield.com/Search`, type
  `OFF`, option `includeid=1`), without `CompanyCode` in the header.
  - Each row has six columns, read by position (column names follow the user's language).
  - Paging continues while rows come back and the offset is below `TotalRows`.
- Twinfield refuses prefixed body elements (HTTP 400), so elements are unprefixed in the default namespace
  `http://www.twinfield.com/`.

## API

```ts
const oauth = new OAuthClient({ clientId, clientSecret, redirectUri }); // Twinfield
const oauth = OAuthClient.connect({ clientId, clientSecret, redirectUri }); // twinfield-connect, PKCE on

const { url, state, nonce, codeVerifier } = await oauth.createAuthorizationUrl({ scopes?, state?, nonce?, pkce? });
const tokens = await oauth.exchangeCode(code, { codeVerifier }); // TokenSet
const tokens = await oauth.refresh(refreshToken); // keeps the old refresh token when none is returned
const validation = await oauth.validateAccessToken(tokens.accessToken); // cluster, organisation, user

interface AccessTokenProvider {
	getSession(signal?: AbortSignal): Promise<Session>;
}
interface Session {
	accessToken: string;
	expiresAt: number;
	clusterUrl: string;
	userCode: string;
	organisation: { id: string; code: string };
}

new StaticAccessTokenProvider(session);
StaticAccessTokenProvider.fromValidation(accessToken, validation);
new RefreshTokenProvider({ oauth, refreshToken, cache?, onRefreshToken? });

const twinfield = new Twinfield({ tokens, fetch? });
await twinfield.offices.list(); // OfficeSummary[]
await twinfield.offices.search('10*').inCode().limit(25).get(); // { totalRows, items }
for await (const office of twinfield.offices.search()) {}
twinfield.lastRateLimit;
```

## Decisions

- **One async `getSession()`** instead of PHP's four synchronous getters (`accessToken()`, `clusterUrl()`, …).
  JS cannot block on a refresh, and the token and its cluster belong together.
- **The token provider is the seam for token sources.** Direct OAuth and Connect differ only in `OAuthClient`
  configuration. Other sources, such as a backend that holds the user's session, implement
  `AccessTokenProvider`.
- **`RefreshTokenProvider` de-duplicates concurrent refreshes.** Workers handle many requests in one isolate, and
  a rotated refresh token must not be used twice.
  - It stores a new session under both the old and the new refresh token, because other processes may still hold
    the old one.
  - Unlike the PHP version, the refresh is not aborted with one caller's signal, because other callers may be
    waiting for it.
- **An async `TokenCache` instead of PSR-6**, so Cloudflare KV, Redis or a `Map` can back it.
- **Plain data objects** (`OfficeSummary`, `Organisation`) instead of classes. They serialize to JSON as they are,
  e.g. in a Worker response.
- **Times are milliseconds since the epoch** (`expiresAt`), like `Date.now()`.
- **An injectable `fetch` everywhere.** The default is `globalThis.fetch`.
- **Built with `tsc`, not a bundler.** The output is plain ESM next to `.d.ts` files, with one dependency
  (`fast-xml-parser`).
