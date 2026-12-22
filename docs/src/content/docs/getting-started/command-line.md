---
title: Command line and scripts
description: Log in to Twinfield once with npx twf login, and use that login in Node.js scripts, tests and CI with defaultCredentials().
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield login in Node.js scripts, tests and CI'
---

Log in once from the command line. You need a Twinfield account, but no client ID of your own: the login goes
through [Twinfield Connect](/guides/twinfield-connect/).

```sh
npx twf login
```

This opens the Twinfield login in your browser and stores the login in `~/.config/twinfield/credentials.json`.
Then use it in a script:

```ts
import { Twinfield } from '@solvebeam/twinfield';
import { defaultCredentials } from '@solvebeam/twinfield/node';

const twinfield = new Twinfield({ tokens: await defaultCredentials() });

for (const office of await twinfield.offices.list()) {
	console.log(office.code, office.name);
}
```

`defaultCredentials()` refreshes the access token when it expires and writes the new tokens back. It works like
`gcloud auth application-default login` or `gh auth login`, and uses the same file as the PHP
[twinfield-cli](https://github.com/solvebeam/twinfield-cli): a login from `vendor/bin/twf login` works here too,
and the other way around.

## Commands

```sh
npx twf status                   # show the logins
npx twf office list              # list the offices; --json, --limit=10, or a pattern: '*Holding*'
npx twf token                    # print a valid access token, e.g. for curl
npx twf login --profile=acme     # a second organisation: defaultCredentials({ profile: 'acme' })
npx twf login --manual           # paste the redirected URL yourself, e.g. over SSH
npx twf logout
```

The command is also installed as `twinfield`.

## In CI

Set `TWINFIELD_REFRESH_TOKEN`, `TWINFIELD_CONNECT_CLIENT_ID` and `TWINFIELD_CONNECT_CLIENT_SECRET` (the values are in
`credentials.json`), or `TWINFIELD_CLIENT_ID` and `TWINFIELD_CLIENT_SECRET` for your own client.
`defaultCredentials()` then uses those instead of the file.

## Not for applications

`@solvebeam/twinfield/node` uses `node:fs` and `node:http`, so it runs on Node.js, Bun and Deno, not on Cloudflare
Workers. It is for scripts, tests and examples. In an application where users log in themselves, store each user's
refresh token yourself: see [Log in (OAuth 2.0)](/guides/oauth2/) and [Access tokens](/guides/access-tokens/).

See the [Node.js example](/examples/node/) for a complete script.
