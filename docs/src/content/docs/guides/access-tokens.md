---
title: Access tokens
description: Give the Twinfield client its access tokens with a refresh token, share them in a cache, or bring your own token source.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield access tokens in JavaScript'
---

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
```

`oauth` is the `OAuthClient` you logged in with: see [Log in (OAuth 2.0)](/guides/oauth2/). For scripts on your own
machine, `defaultCredentials()` does all of this with the login of `npx twf login`: see
[Command line and scripts](/getting-started/command-line/).

## Token cache

Pass a `cache` to share access tokens between requests, isolates or processes. Any store with an async `get` and
`set` works, for example Cloudflare KV:

```ts
const cache: TokenCache = {
	get: (key) => env.KV.get(key, 'json'),
	set: (key, session, expiresAt) =>
		env.KV.put(key, JSON.stringify(session), { expiration: Math.floor(expiresAt / 1000) }),
};
```

Cache keys are `twinfield.access_token.<SHA-256 of the refresh token>`. The
[Cloudflare Worker example](/examples/cloudflare-worker/) uses such a cache.

## Your own token source

`AccessTokenProvider` is a small interface: `getSession()`, and optionally `invalidate()`. Implement it to get tokens
from anywhere else. `StaticAccessTokenProvider` wraps a fixed token, which is useful for scripts and tests:

```ts
const tokens = StaticAccessTokenProvider.fromValidation(accessToken, await oauth.validateAccessToken(accessToken));
```

## Refused tokens

When Twinfield refuses an access token before it expires, e.g. because it was revoked (HTTP 401 or fault 354
`TokenInvalid`), the client calls the optional `invalidate(session)` of the provider and sends the request once more
with the next session. `RefreshTokenProvider` and the Node.js `ProfileTokenProvider` then refresh, also when a cache
or the credentials file still holds the refused token. Without `invalidate()` the error is thrown as it is.

## Trusted cluster URLs

The client only sends the access token to a cluster URL with `https` on `twinfield.com` or a subdomain of it, so a
provider or cache that hands out another URL cannot leak the token. To go through a proxy, pass your own check:

```ts
const twinfield = new Twinfield({ tokens, isTrustedClusterUrl: (url) => url.host === 'twinfield-proxy.internal' });
```
