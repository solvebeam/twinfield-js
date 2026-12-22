---
title: Twinfield Connect
description: Log in to Twinfield from JavaScript without a client ID of your own, through Twinfield Connect, the OAuth proxy of SolveBeam.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield login in JavaScript without a client ID'
---

To log in to Twinfield your application needs a client ID from Twinfield, and to get one you have to pass Twinfield's
certification. [Twinfield Connect](https://connect.twinfield.solvebeam.com) is an OAuth proxy of SolveBeam that lets
your application log in through SolveBeam's certified Twinfield client instead. It is built into the SDK:
`OAuthClient.connect()`.

## When to use it

- You want to try the SDK, or build something for your own organisation, without requesting a client ID. The
  [command line](/getting-started/command-line/) (`npx twf login`) uses it too.
- You build an application that others install on their own site, so you do not know the redirect URL in advance.

With your own Twinfield client ID, use `new OAuthClient()` instead: see [Log in (OAuth 2.0)](/guides/oauth2/).

## How it works

1. Your application registers once with Twinfield Connect and gets a client ID and secret. These are of Twinfield
   Connect, not of Twinfield.
2. To log in, you send the user to Twinfield Connect. It shows the name of your application and the host the user
   returns to, and then sends the user on to Twinfield.
3. After the login the user comes back on your redirect URI with a code, which you exchange for tokens at Twinfield
   Connect.

The access token is a normal Twinfield access token. API calls go directly to Twinfield, not through Twinfield
Connect.

Good to know:

- Twinfield asks the user for permission in the name of SolveBeam, not of your application.
- The refresh token only works with Twinfield Connect. When you switch to your own client ID later, your users have to
  log in again.
- Refreshing an access token goes through Twinfield Connect, so your application depends on it being reachable.

## Register

Do this once per application or site, not per user. Store the client ID and secret next to your other credentials;
the secret is not shown again.

```ts
import { registerConnectClient } from '@solvebeam/twinfield';

const { clientId, clientSecret } = await registerConnectClient({
	clientName: 'My application',
	redirectUris: ['https://example.com/twinfield/callback'],
});
```

The client name is 1 to 100 characters. A redirect URI is an `https` URL, or `http` on `localhost`, `127.0.0.1` or
`[::1]` for development; give 1 to 10.

## Log in

`OAuthClient.connect()` gives the same `OAuthClient` as for your own Twinfield client, with the endpoints of Twinfield
Connect and PKCE on. Twinfield Connect requires PKCE: store the `codeVerifier` with the state, and give it back to
`exchangeCode()`.

```ts
import { OAuthClient } from '@solvebeam/twinfield';

const oauth = OAuthClient.connect({ clientId, clientSecret, redirectUri: 'https://example.com/twinfield/callback' });

// 1. Send the user to Twinfield, via Twinfield Connect.
const { url, state, nonce, codeVerifier } = await oauth.createAuthorizationUrl();

// 2. On your redirect URI: check the state, then exchange the code.
const tokens = await oauth.exchangeCode(code, { codeVerifier, nonce });

// 3. Store the refresh token.
save(tokens.refreshToken);
```

From here on everything works the same: see [Access tokens](/guides/access-tokens/). The scopes are the same too, see
[Scopes](/guides/oauth2/#scopes). Twinfield Connect passes them on to Twinfield, so the SolveBeam client must be allowed
to request them.
