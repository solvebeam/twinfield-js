<p align="center">
	<a href="https://js.twinfield.solvebeam.com/">
		<img src="https://raw.githubusercontent.com/solvebeam/twinfield-js/main/images/twinfield/twinfield-icon.svg" alt="Twinfield" width="96" height="96">
	</a>
</p>

<h1 align="center">JavaScript Twinfield SDK</h1>

<p align="center">
	Modern JavaScript SDK for the Twinfield API, built on web standards.
	<br>
	<a href="https://js.twinfield.solvebeam.com/"><strong>Documentation</strong></a>
	·
	<a href="examples/">Examples</a>
	·
	<a href="PORTING.md">Coming from PHP</a>
	·
	<a href="https://www.npmjs.com/package/@solvebeam/twinfield">npm</a>
</p>

<p align="center">
	<a href="https://www.npmjs.com/package/@solvebeam/twinfield"><img src="https://img.shields.io/npm/v/@solvebeam/twinfield" alt="Latest version on npm"></a>
	<a href="https://nodejs.org/"><img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen" alt="Node.js 22+"></a>
	<a href="https://github.com/solvebeam/twinfield-js/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/solvebeam/twinfield-js/ci.yml?branch=main&label=ci" alt="CI"></a>
	<a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-strict-blue" alt="TypeScript strict"></a>
	<a href="https://www.npmjs.com/package/@solvebeam/twinfield"><img src="https://img.shields.io/npm/dm/@solvebeam/twinfield" alt="Monthly downloads"></a>
	<a href="LICENSE"><img src="https://img.shields.io/npm/l/@solvebeam/twinfield" alt="License"></a>
</p>

The TypeScript counterpart of [solvebeam/twinfield-php](https://github.com/solvebeam/twinfield-php), with the same
coverage and the same wire format. It needs only `fetch`, `URL`, `TextEncoder` and Web Crypto, so the same code
runs on Cloudflare Workers, Node.js 22+, Bun and Deno. It has no SOAP library: envelopes are built by small typed
functions and sent with `fetch`, and responses are parsed with
[fast-xml-parser](https://github.com/NaturalIntelligence/fast-xml-parser), the only runtime dependency.

> **Status:** covers everything twinfield-php does: authentication, the XML web services, the Command & Query
> web services, the REST API and the Finder. Until 1.0 the API can still change in a minor version. Coming from PHP?
> [PORTING.md](PORTING.md) maps every PHP class to its JavaScript counterpart.

## Install

```sh
npm install @solvebeam/twinfield
```

ESM only, TypeScript types included. Runs on Cloudflare Workers (no `nodejs_compat` needed), Node.js 22+, Bun and
Deno. See [Installation](https://js.twinfield.solvebeam.com/getting-started/installation/).

## Try it

Log in once from the command line. You need a Twinfield account, but no client ID of your own: the login goes
through [Twinfield Connect](https://js.twinfield.solvebeam.com/guides/twinfield-connect/).

```sh
npx twf login
```

Then use the login in a script:

```ts
import { Twinfield } from '@solvebeam/twinfield';
import { defaultCredentials } from '@solvebeam/twinfield/node';

const twinfield = new Twinfield({ tokens: await defaultCredentials() });

for (const office of await twinfield.offices.list()) {
	console.log(office.code, office.name);
}

const company = twinfield.company('1000');

for await (const { code, name } of company.customers.search('*Example*').inName()) {
	console.log(code, name);
}
```

`defaultCredentials()` refreshes the access token when it expires and uses the same file as the PHP
[twinfield-cli](https://github.com/solvebeam/twinfield-cli). See [Command line and scripts](https://js.twinfield.solvebeam.com/getting-started/command-line/).

## Log in from your application

```ts
import { OAuthClient, RefreshTokenProvider, Twinfield } from '@solvebeam/twinfield';

const oauth = new OAuthClient({ clientId, clientSecret, redirectUri: 'https://app.example/callback' });
// or, without a Twinfield client of your own: OAuthClient.connect({ … })

const { url, state, nonce, codeVerifier } = await oauth.createAuthorizationUrl();
// … the user logs in, Twinfield redirects back with a code …
const tokens = await oauth.exchangeCode(code, { codeVerifier, nonce });
// … store tokens.refreshToken, and later:

const twinfield = new Twinfield({
	tokens: new RefreshTokenProvider({ oauth, refreshToken, onRefreshToken: save }),
});
```

See [Log in (OAuth 2.0)](https://js.twinfield.solvebeam.com/guides/oauth2/) and [Access tokens](https://js.twinfield.solvebeam.com/guides/access-tokens/).

## Documentation

The documentation is on **[js.twinfield.solvebeam.com](https://js.twinfield.solvebeam.com/)**:

- **Start here**: [Installation](https://js.twinfield.solvebeam.com/getting-started/installation/),
  [Command line and scripts](https://js.twinfield.solvebeam.com/getting-started/command-line/), [Log in (OAuth 2.0)](https://js.twinfield.solvebeam.com/guides/oauth2/),
  [Twinfield Connect](https://js.twinfield.solvebeam.com/guides/twinfield-connect/), [Access tokens](https://js.twinfield.solvebeam.com/guides/access-tokens/),
  [Offices and companies](https://js.twinfield.solvebeam.com/guides/companies/), [Errors](https://js.twinfield.solvebeam.com/guides/errors/),
  [Rate limits](https://js.twinfield.solvebeam.com/guides/rate-limits/), [Custom fetch and timeouts](https://js.twinfield.solvebeam.com/guides/fetch/)
- **Web services**: [XML web services (ProcessXml)](https://js.twinfield.solvebeam.com/guides/process-xml/),
  [Command & Query](https://js.twinfield.solvebeam.com/guides/command-query/), [REST API](https://js.twinfield.solvebeam.com/guides/rest-api/), [Finder](https://js.twinfield.solvebeam.com/guides/finder/)
- **Master data**: [Articles](https://js.twinfield.solvebeam.com/guides/articles/), [Bank books and cash books](https://js.twinfield.solvebeam.com/guides/bank-and-cash-books/),
  [Budgets](https://js.twinfield.solvebeam.com/guides/budgets/), [Currencies](https://js.twinfield.solvebeam.com/guides/currencies/),
  [Customers and suppliers](https://js.twinfield.solvebeam.com/guides/customers-and-suppliers/), [Dimensions](https://js.twinfield.solvebeam.com/guides/dimensions/),
  [Dimension types and groups](https://js.twinfield.solvebeam.com/guides/dimension-types-and-groups/), [Fixed assets](https://js.twinfield.solvebeam.com/guides/fixed-assets/),
  [Rates](https://js.twinfield.solvebeam.com/guides/rates/), [Users](https://js.twinfield.solvebeam.com/guides/users/), [VAT codes](https://js.twinfield.solvebeam.com/guides/vat-codes/)
- **REST API**: [Bank feeds](https://js.twinfield.solvebeam.com/guides/bank-feeds/), [Ledger accounts](https://js.twinfield.solvebeam.com/guides/ledger-accounts/),
  [Posting rules](https://js.twinfield.solvebeam.com/guides/posting-rules/), [Sales articles](https://js.twinfield.solvebeam.com/guides/sales-articles/)
- **Transaction data**: [Transactions](https://js.twinfield.solvebeam.com/guides/transactions/),
  [Deleted transactions and blocked values](https://js.twinfield.solvebeam.com/guides/deleted-transactions/),
  [Electronic bank statements](https://js.twinfield.solvebeam.com/guides/electronic-bank-statements/), [Sales invoices](https://js.twinfield.solvebeam.com/guides/sales-invoices/),
  [Time entries](https://js.twinfield.solvebeam.com/guides/time-entries/)
- **Request data**: [Browse data](https://js.twinfield.solvebeam.com/guides/browse-data/)
- **Miscellaneous**: [VAT returns](https://js.twinfield.solvebeam.com/guides/declarations/), [Reporting structures](https://js.twinfield.solvebeam.com/guides/hierarchies/),
  [Matching](https://js.twinfield.solvebeam.com/guides/matching/), [Pay & Collect](https://js.twinfield.solvebeam.com/guides/pay-and-collect/), [Periods](https://js.twinfield.solvebeam.com/guides/periods/)
- **Twinfield knowledge base**: [API best practices](https://js.twinfield.solvebeam.com/knowledge-base/api-best-practices/),
  [Rate limits and concurrency limits](https://js.twinfield.solvebeam.com/knowledge-base/rate-limits-and-concurrency-limits/),
  [Keeping a shadow database with transactions](https://js.twinfield.solvebeam.com/knowledge-base/shadow-database-with-transactions/),
  [Sales invoice or sales transaction?](https://js.twinfield.solvebeam.com/knowledge-base/sales-invoice-or-sales-transaction/)

The site is built from [`docs/`](docs/); see [Development and testing](https://js.twinfield.solvebeam.com/reference/development/#these-docs).

## Examples

- [`examples/node`](examples/node): `npx twf login`, then `npm run offices`.
- [`examples/cloudflare-worker`](examples/cloudflare-worker): log in, store the refresh token in KV, and list
  the offices.

## Development

```sh
npm install
npm run lint
npm run typecheck
npm test
npm run build
```

See [Development and testing](https://js.twinfield.solvebeam.com/reference/development/) for the other commands, the fixtures and the live tests.

## Links

- [Twinfield tools of SolveBeam](https://twinfield.solvebeam.com/): the SDKs, the command line tool and the MCP server
- [Compare the Twinfield packages for JavaScript](https://twinfield.solvebeam.com/javascript/)

## License

MIT
