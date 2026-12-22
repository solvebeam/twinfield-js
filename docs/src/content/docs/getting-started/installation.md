---
title: Installation
description: Install the Twinfield JavaScript SDK from npm. It runs on Node.js 22, Bun, Deno and Cloudflare Workers, with TypeScript types.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Install the Twinfield JavaScript SDK from npm'
---

## Requirements

- A runtime with `fetch`, `URL`, `TextEncoder` and Web Crypto: Node.js 22 or newer, Bun, Deno or Cloudflare Workers
- A Twinfield account. To log in from your own application you also need a client ID and secret from the
  [Twinfield developer portal](https://developers.twinfield.com), or a client of
  [Twinfield Connect](/guides/twinfield-connect/).

## Install

```sh
npm install @solvebeam/twinfield
```

The package is ESM only and has its TypeScript types included. It has one runtime dependency,
[fast-xml-parser](https://github.com/NaturalIntelligence/fast-xml-parser). There is no SOAP library: envelopes are
built by small typed functions and sent with `fetch`.

```ts
import { Twinfield } from '@solvebeam/twinfield';
```

## Supported runtimes

| Runtime            | Version                                                     |
| ------------------ | ----------------------------------------------------------- |
| Cloudflare Workers | no `nodejs_compat` needed                                   |
| Node.js            | 22 or newer                                                 |
| Bun                | 1.x                                                         |
| Deno               | 2.x                                                         |
| Browsers           | technically yes, but never put a client secret in a browser |

## Two entry points

| Import | For |
|---|---|
| `@solvebeam/twinfield` | The SDK. Web standards only, so it runs everywhere. |
| `@solvebeam/twinfield/node` | The `twf` command line, `defaultCredentials()` and the credentials file. Uses `node:fs` and `node:http`, so it runs on Node.js, Bun and Deno, not on Cloudflare Workers. See [Command line and scripts](/getting-started/command-line/). |

## Next steps

- Try it from the command line: [Command line and scripts](/getting-started/command-line/).
- Log in from your own application: [Log in (OAuth 2.0)](/guides/oauth2/).
- Coming from the PHP SDK? [Coming from PHP](/reference/porting/) maps every PHP class to its JavaScript counterpart.
