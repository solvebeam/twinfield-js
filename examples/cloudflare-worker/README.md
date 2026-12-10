# Cloudflare Worker

A Worker that logs in with Twinfield, stores the refresh token in KV and lists the offices. It runs without
`nodejs_compat`: the SDK needs only `fetch`, `URL`, `TextEncoder` and Web Crypto.

| Route           | What it does                                                                                 |
| --------------- | -------------------------------------------------------------------------------------------- |
| `GET /login`    | Redirects to the Twinfield login, through twinfield-connect or your own Twinfield client.    |
| `GET /callback` | Checks the state, exchanges the code and stores the refresh token in KV.                     |
| `GET /offices`  | Lists the offices as JSON. Access tokens are shared between requests with a KV `TokenCache`. |

This is a demo for one user: the refresh token is stored under a single KV key. A real app stores it per user.

## Run it

```sh
npm install
npx wrangler kv namespace create TWINFIELD   # put the id in wrangler.jsonc
cp .dev.vars.example .dev.vars               # fill in the client ID and secret
npm run dev
```

Then open `http://localhost:8787/login`.

`TWINFIELD_LOGIN` in `wrangler.jsonc` chooses how to log in:

- `connect` (default): through [twinfield-connect](https://connect.twinfield.solvebeam.com), the OAuth proxy of
  SolveBeam. Use the client ID and secret of a twinfield-connect client, made once with `registerConnectClient()`.
- `twinfield`: with your own client from the Twinfield developer portal. Register
  `http://localhost:8787/callback` as redirect URI.

To deploy, set the secrets with `npx wrangler secret put TWINFIELD_CLIENT_ID` and `TWINFIELD_CLIENT_SECRET`, then run
`npm run deploy`.

## The token cache

```ts
function kvTokenCache(kv: KVNamespace): TokenCache {
	return {
		get: (key) => kv.get<Session>(key, 'json'),
		set: async (key, value, expiresAt) => {
			// KV needs an expiration at least 60 seconds ahead.
			const expiration = Math.max(Math.floor(expiresAt / 1000), Math.floor(Date.now() / 1000) + 60);
			await kv.put(key, JSON.stringify(value), { expiration });
		},
	};
}
```
