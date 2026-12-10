<p align="center">
	<a href="https://github.com/solvebeam/twinfield-js">
		<img src="https://raw.githubusercontent.com/solvebeam/twinfield-js/main/images/twinfield/twinfield-icon.svg" alt="Twinfield" width="96" height="96">
	</a>
</p>

<h1 align="center">JavaScript Twinfield SDK</h1>

<p align="center">
	Modern JavaScript SDK for the Twinfield API, built on web standards.
	<br>
	<a href="examples/"><strong>Examples</strong></a>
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

ESM only, TypeScript types included.

## Try it

Log in once from the command line. You need a Twinfield account, but no client ID of your own: the login goes
through [twinfield-connect](https://connect.twinfield.solvebeam.com).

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

```sh
npx twf status                   # show the logins
npx twf office list              # list the offices; --json, --limit=10, or a pattern: '*Holding*'
npx twf token                    # print a valid access token, e.g. for curl
npx twf login --profile=acme     # a second organisation: defaultCredentials({ profile: 'acme' })
npx twf login --manual           # paste the redirected URL yourself, e.g. over SSH
npx twf logout
```

In CI, set `TWINFIELD_REFRESH_TOKEN`, `TWINFIELD_CONNECT_CLIENT_ID` and `TWINFIELD_CONNECT_CLIENT_SECRET` (the
values are in `credentials.json`), or `TWINFIELD_CLIENT_ID` and `TWINFIELD_CLIENT_SECRET` for your own client.
`defaultCredentials()` then uses those instead of the file.

`@solvebeam/twinfield/node` uses `node:fs` and `node:http`, so it runs on Node.js, Bun and Deno, not on Cloudflare
Workers. It is for scripts, tests and examples. In an application where users log in themselves, store each
user's refresh token yourself, as described below.

To check the SDK against your own administration, `npm run test:live` runs read-only tests on the live API with
this login (`tests/live`). Set `TWINFIELD_COMPANY` to pick the company; without a login, the tests are skipped.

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
  OAuth proxy of SolveBeam for apps without their own Twinfield client. Register a client once with
  `registerConnectClient({ clientName, redirectUris })`. The proxy uses PKCE, which the SDK handles for you. API
  calls go straight to Twinfield; the proxy only issues tokens.

Both work the same from here on.

```ts
import { OAuthClient } from '@solvebeam/twinfield';

const oauth = OAuthClient.connect({ clientId, clientSecret, redirectUri: 'https://app.example/callback' });
// or: new OAuthClient({ clientId, clientSecret, redirectUri })

// 1. Send the user to Twinfield. Store state, nonce and codeVerifier, e.g. in an HttpOnly cookie.
const { url, state, nonce, codeVerifier } = await oauth.createAuthorizationUrl();

// 2. On the callback: check the state, then exchange the code (valid for 5 minutes). With the nonce, the SDK checks
//    that the ID token belongs to this login.
const tokens = await oauth.exchangeCode(code, { codeVerifier, nonce });
// tokens.accessToken (one hour), tokens.refreshToken: store the refresh token.

// 3. Optional: who logged in, and which cluster serves the organisation.
const { organisation, userCode, clusterUrl } = await oauth.validateAccessToken(tokens.accessToken);
const { subject, claims } = await oauth.userInfo(tokens.accessToken);
```

`exchangeCode()` with a `nonce` throws `OAuthError` (`invalid_id_token`) when the ID token has another nonce. It
reads the ID token without checking its signature, which is fine for a token straight from the token endpoint;
`idTokenClaims(tokens.idToken)` gives its claims the same way. `userInfo()` and `validateAccessToken()` always ask
Twinfield itself, also through twinfield-connect.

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

// An office with all its settings:
const office = await twinfield.offices.get('1000');
console.log(office.general.baseCurrency.code, office.vatManagement.taxGroup?.code);
```

## Companies

Most web services work on one company (office, administration). `company()` returns a client for it; the
client itself stays as it is. It takes a code, an office or a company reference:

```ts
const company = twinfield.company('1000'); // or twinfield.company(office)

const office = await company.offices.current();
const companyId = await company.companyId(); // the GUID the REST API needs, looked up once
```

All clients from one `new Twinfield()` share the token provider, the company GUIDs and `lastRateLimit`.

## XML web services

`processXml()` sends a request to the XML web services and throws a `ProcessXmlError` when Twinfield did not
process it. Read the response with a strict reader, which puts the path in every error:

```ts
const result = await twinfield
	.company('1000')
	.processXml('<read><type>dimensions</type><office>1000</office><dimtype>DEB</dimtype><code>1000</code></read>');
const customer = result.reader();
console.log(customer.string('name'), customer.child('financials').int('duedays'));

for (const warning of result.warnings()) {
	console.log(warning.path, warning.text); // e.g. transactions/transaction[2]/header/date
}
```

Build requests with `element()`, which escapes text, or pass any XML string. Comments and whitespace between
elements are removed before sending.

Dates are ISO 8601 strings without time zone (`2026-01-31`, `2026-01-31T09:30:00`), in the local time of
Twinfield, and amounts are strings with two decimals (`'12.50'`), so no precision is lost.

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

`AccessTokenProvider` is a small interface: `getSession()`, and optionally `invalidate()`. Implement it to get tokens from anywhere else.
`StaticAccessTokenProvider` wraps a fixed token, which is useful for scripts and tests:

```ts
const tokens = StaticAccessTokenProvider.fromValidation(accessToken, await oauth.validateAccessToken(accessToken));
```

When Twinfield refuses an access token before it expires, e.g. because it was revoked (HTTP 401 or fault 354
`TokenInvalid`), the client calls the optional `invalidate(session)` of the provider and sends the request once more
with the next session. `RefreshTokenProvider` and the Node.js `ProfileTokenProvider` then refresh, also when a cache
or the credentials file still holds the refused token. Without `invalidate()` the error is thrown as it is.

The client only sends the access token to a cluster URL with `https` on `twinfield.com` or a subdomain of it, so a
provider or cache that hands out another URL cannot leak the token. To go through a proxy, pass your own check:
`new Twinfield({ tokens, isTrustedClusterUrl: (url) => url.host === 'twinfield-proxy.internal' })`.

### Timeouts

Requests to the login server (`OAuthClient`) time out after 30 seconds, or the `timeout` you pass, so a token
refresh that hangs does not block every request waiting for it. Requests to Twinfield have no timeout by default,
because a large ProcessXml request can take minutes; pass one in milliseconds with
`new Twinfield({ tokens, timeout: 120_000 })`. A request that takes longer fails with a `DOMException` named
`TimeoutError`; your own `signal` still works next to it.

## Periods

```ts
const periods = twinfield.company('1000').periods;

await periods.years(); // [2024, 2025]
for (const { period, name, endDate, open } of await periods.list(2025)) {
	console.log(formatPeriod(period), name, endDate, open);
}
if (!(await periods.get('2025/01')).open) await periods.open('2025/01');
```

A period is plain data, `{ year, number }`. Build it with `periodOf(2025, 1)` or `parsePeriod('2025/01')`; the
methods also take the string.

## Dimensions: accounts, cost centers, projects and activities

```ts
const company = twinfield.company('1000');

for await (const { code, name } of company.profitAndLossAccounts.search('8*').inCode()) console.log(code, name);

const account = await company.profitAndLossAccounts.get('8000'); // DimensionNotFoundError when it does not exist
await company.profitAndLossAccounts.create({
	code: '8010',
	name: 'Revenue services',
	vatCode: 'VH',
	subAnalysis: 'required',
	childValidations: [dimensionTypeValidation('KPL')],
});
await company.costCenters.update('100', { name: 'Sales & marketing' });
await company.projects.create({ code: 'P0100', name: 'Website', customer: '1010', rate: 'T001', billable: true });
await company.activities.delete('A002'); // 'deleted', or 'hidden' when it is in use
```

`balanceSheetAccounts`, `profitAndLossAccounts`, `costCenters`, `projects` and `activities` all have `search()`,
`get()`, `find()`, `create()` (refuses a code in use), `update()`, `save()`, `delete()` and `activate()`. `update()`
reads first: leave a field out to keep it, `null` clears it.

## Customers and suppliers

```ts
const customers = twinfield.company('1000').customers;

for await (const { code, name } of customers.search('*Example*').inName()) console.log(code, name);

const customer = await customers.get('1000');
console.log(customer.financials.dueDays, defaultAddress(customer)?.city, defaultBank(customer)?.iban);

const created = await customers.create({
	name: 'Example B.V.', // no code: Twinfield gives the next free one
	financials: { dueDays: 30, vatCode: 'VH', meansOfPayment: 'paymentfile', payCode: 'SEPANLDD' },
	addresses: [{ type: 'invoice', default: true, name: 'Example B.V.', city: 'Amsterdam', country: 'NL' }],
	banks: [{ default: true, iban: 'NL91 ABNA 0417 1643 00', ascription: 'Example B.V.' }],
});
await customers.update(created.code, { financials: { dueDays: 14 } });

for await (const change of customers.changes('2026-03-01T00:00:00Z')) console.log(change.id, change.status);
```

`twinfield.company('1000').suppliers` works the same, with `meansOfPayment` `none`, `paymentfile` or `cheques`. A
list you pass to `update()` (addresses, bank accounts, groups, posting rules, payment conditions) replaces the current
one: keep an address or bank account by passing its `id`; a posting rule you leave out is deleted. `changes()` uses
the REST API.

## Dimension types and groups

```ts
const company = twinfield.company('1000');

const customers = await company.dimensionTypes.get('DEB');
console.log(customers.mask, customers.levels.financial, customers.addressLabels.field4);
matchesCodeMask(customers.mask, '1010'); // whether a new customer code is allowed
await company.dimensionTypes.update('DEB', { addressLabels: { field6: 'IBAN' } });
await company.dimensionTypes.search().financialLevel(2).toArray(); // CRD, DEB, KPL

await company.dimensionGroups.create({
	code: 'KEY-ACCOUNTS',
	name: 'Key accounts',
	dimensions: [{ type: 'DEB', code: '1000' }],
});
await company.dimensionGroups.update('KEY-ACCOUNTS', { add: [{ type: 'DEB', code: '1001' }] });
await company.dimensionGroups.delete('KEY-ACCOUNTS');
```

Dimension types cannot be created or deleted: only their name, mask and address labels change. Twinfield creates a
dimension group for any unknown code it gets, even in a read, so `get()`, `update()` and `delete()` check the code
in the Finder first. `delete()` empties the group before it deletes it, so no dimension keeps referring to it.

## Bank books and cash books

```ts
const bankBooks = twinfield.company('1000').bankBooks;

for await (const { code, name } of bankBooks.search('*')) console.log(code, name);

const ing = await bankBooks.get('ING'); // BankBookNotFoundError when it does not exist
await bankBooks.create({ code: 'ABN', name: 'ABN AMRO', generalLedgerAccount: '1120' });
await bankBooks.update('ING', { shortName: null, bankAccount: { bic: 'INGBNL2A' } });
```

`update()` reads the book first and sends a command only for what changed: leave a field out to keep it, `null`
removes it. `twinfield.company('1000').cashBooks` works the same, without the bank account.

## Budgets

```ts
const budgets = twinfield.company('1000').budgets;

for await (const { code, name } of budgets.search()) console.log(code, name);

const totals = await budgets.totals('001', 2025, { by: 'costCenter', periods: { from: 1, to: 6 } });
for (const { period, generalLedgerAccount, dimension2, budget, actual } of totals) {
	console.log(period, generalLedgerAccount, dimension2, budget.total, actual.total);
}
```

Amounts are exact decimal strings, e.g. `-15000.0000`.

On the REST API budgets have a GUID and lines, which you can write, copy, spread, import and export:

```ts
const budget = await budgets.create({ code: '2027', name: 'Budget 2027' });
const key = { period: '2027/01', unitOfMeasure: 'monetary', generalLedgerAccountId } as const;

await budgets.createLine(budget.id, key, '1000.00');
await budgets.copyLines(budget.id, 2026, 2027, '1.03'); // 3% more
for await (const line of budgets.lines(budget.id, 2027).type('monetary')) console.log(line.period, line.debit);
```

`twinfield.company('1000').spreadingTemplates` manages the templates `spread()` uses.

## REST API

For REST endpoints without a resource, `rest()` sends a request. `{organisationId}` and `{companyId}` become the
GUIDs of the client; decimals in a body go as `jsonNumber('…')`, so no float is sent:

```ts
const response = await company.rest('GET', '/organisations/{organisationId}/companies/{companyId}/budgeting/budgets', {
	query: { searchPattern: '20*' },
});
for (const item of response.json().list('items')) console.log(item.string('code'));
```

## Fixed assets

The new fixed assets module is on the REST API (scope `readFixedAssets`) and read-only:

```ts
const fixedAssets = twinfield.company('1000').fixedAssets;

for await (const asset of fixedAssets.search().status('active').regime('fiscal')) {
	console.log(asset.code, asset.description, asset.netBookValue);
}

const asset = await fixedAssets.get(id); // depreciation per regime, classes, cost centers, …
const history = await fixedAssets.actions(id); // created, depreciated, disposed, … with their transactions
const classes = await fixedAssets.classes().toArray();

const reportId = await fixedAssets.queueReconciliationReport({ period: '2026/12', regime: 'fiscal' });
if (await fixedAssets.isReconciliationReportReady(reportId)) {
	const report = await fixedAssets.downloadReconciliationReport(reportId);
}
```

The classic fixed assets module (dimension type `AST`, XML web services) shares no data with it. It has its own
resources, `classicFixedAssets` and `classicAssetMethods`:

```ts
const company = twinfield.company('1000');

await company.classicAssetMethods.create({
	code: 'VAN',
	name: 'Vans 5 years linear',
	calculation: { method: 'linear', periods: 60 },
	balanceAccounts: { purchaseValue: '0300', depreciation: '0310' },
	profitLossAccounts: { depreciation: '4730' },
});

const asset = await company.classicFixedAssets.create({
	name: 'Delivery van', // no code: Twinfield gives the next free one
	method: 'VAN',
	costCenter: '00000',
	purchaseDate: '2026-03-15',
	depreciateFrom: '2026/04',
});
await company.classicFixedAssets.update(asset.code, { residualValue: '2500.00' });
```

`update()` of a fixed asset sends only the changes. Twinfield locks some settings, e.g. the begin period of an active
asset (`asset.lockedFields`); changing one throws `ClassicFixedAssetLockedError` before anything is sent.

## Electronic bank statements

```ts
const statements = twinfield.company('1000').electronicBankStatements;

const statement = await statements.create({
	iban: 'NL91ABNA0417164300',
	date: '2026-11-09',
	lines: [
		{ debitCredit: 'credit', value: '151.00', description: 'Invoice 2026-0042' },
		{ debitCredit: 'debit', value: '7.50', description: 'Bank costs' },
	],
});
console.log(statement.lines[0]?.dimensions[2]?.code); // the customer Twinfield allocated it to

for (const { bankBook, number, lines } of await statements.list('2026-11-01', '2026-11-30')) {
	console.log(bankBook, number, lines.length);
}
```

`createMany()` imports several statements in one request and gives a result per statement, `created` or `failed`.

## Transactions

Journal, sales and purchase transactions are plain objects. The SDK checks them before anything is sent, and
calculates the total line of a sales or purchase invoice from its lines, so the transaction always balances.

```ts
const company = twinfield.company('1000');

const memo = await company.journalTransactions.create({
	dayBook: 'MEMO',
	date: '2026-11-30',
	lines: [
		{ debitCredit: 'debit', dim1: '4008', value: '435.55' },
		{ debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '435.55', invoiceNumber: '11001770' },
	],
});
await company.journalTransactions.update('MEMO', memo.number, { freeText1: 'Correction' });
await company.journalTransactions.post('MEMO', memo.number);

const invoice = await company.salesTransactions.create({
	dayBook: 'VRK',
	customer: '1000',
	invoiceNumber: '2026-0042',
	date: '2026-11-09',
	dueDate: '2026-12-09',
	lines: [{ dim1: '8000', value: '100.00', vatCode: 'VH', vatValue: '21.00' }], // revenue: credit
});
console.log(invoice.value, invoice.total.openBaseValue); // '121.00' '121.00'

for await (const open of company.purchaseTransactions.openInvoices().supplier('2000')) {
	console.log(open.invoiceNumber, open.amount);
}
```

A sales or purchase line without `debitCredit` takes the side of an invoice line (credit for sales, debit for
purchase), and the other side with `creditNote: true`. New transactions are provisional unless you set `final: true`.
`update()` reads the transaction first and keeps what you leave out; `saveMany()` saves several in one request and
gives a result per transaction, `saved` or `failed`. A transaction that does not exist, or was deleted, throws
`TransactionNotFoundError`.

Bank and cash transactions are one statement each. A line is `credit` when money comes in and `debit` when it goes
out; the SDK calculates the total line on the bank or cash account and, with `startValue`, the closing balance:

```ts
await company.bankTransactions.create({
	dayBook: 'BNK',
	account: '1010', // the generalLedgerAccount of the bank book
	date: '2026-11-03',
	statementNumber: 245,
	startValue: '1000.00',
	lines: [{ debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '121.00', invoiceNumber: '2026-0042' }],
});

const reversed = await company.reversalTransactions.postFinal('MEMO', 202600003); // a TransactionReference
const spread = await company.spreadTransactions.postFinal('INK', 202600001, {
	intermediateAccount: '2500',
	startPeriod: '2026/01',
	endPeriod: '2026/12',
});
```

Spread settings with `lines` (`[{ lineId: 2, startPeriod, endPeriod }]`) spread per detail line.

## Browse data

Financial data such as general ledger transaction lines, open items and balances comes from
[browse data](https://developers.twinfield.com/documentation/api/request-data/browse-data/): a browse code with the
columns you want and selection criteria. The query is immutable, and the rows are read strictly, with the reader for
the type of each column:

```ts
import { BrowseCode } from '@solvebeam/twinfield';

const result = await twinfield
	.company('1000')
	.browse(BrowseCode.GeneralLedgerDetailsV3)
	.columns('fin.trs.head.code', 'fin.trs.head.number', 'fin.trs.line.dim1', 'fin.trs.line.valuesigned')
	.between('fin.trs.head.yearperiod', '2026/00', '2026/55')
	.equal('fin.trs.head.status', 'normal')
	.get();

for (const row of result) {
	console.log(row.string('fin.trs.head.code'), row.int('fin.trs.head.number'), row.amount('fin.trs.line.valuesigned'));
	console.log(row.transactionLine); // { company, dayBook, number, line }, or null for totals
}
```

Always send a criterion on `fin.trs.head.status`: Twinfield does not apply the default criteria of the browse
definition, so you would also get draft transactions, which all have number `-1`. A criterion on a field that is not
a column only selects. For the transactions changed since the last download, use
`betweenDateTimes('fin.trs.head.modified', since, new Date())`; Twinfield uses UTC.

`twinfield.browseDefinitions.get('030_3')` gives the fields of a browse code and which of them can be a criterion;
`browseDefinitions.fields()` the data type of every field and, for fields with a fixed list, the values. The
definitions of all browse codes are also in
[twinfield-browse-definitions](https://github.com/solvebeam/twinfield-browse-definitions).

## Pay and collect

[Pay & Collect](https://developers.twinfield.com/documentation/api/miscellaneous/pay-and-collect/) creates payment
runs (paying suppliers) and direct debit runs (collecting from customers) from the open invoices, and their SEPA
files:

```ts
const payAndCollect = twinfield.company('1000').payAndCollect;

const { run, messages } = await payAndCollect.create({
	payType: 'SEPANLCT',
	payDate: '2026-11-12',
	period: '2026/11',
	method: 'SummariseAndDeduct',
	maxDueDate: '2026-11-30',
});
let version = await payAndCollect.modify(run, { summaries: [{ id: 3, included: false }] });
version = await payAndCollect.authorise(run, version);
version = await payAndCollect.post(run, version); // can't be undone
const files = await payAndCollect.createFiles(run, version); // files.files: a Uint8Array per file, e.g. SEPA XML
await payAndCollect.finish(run, files.version);
```

Every step that changes a run needs its version (`touched` and `modified`) and returns the new one, with its
warnings; without a version, the version the run was read with is used. Twinfield refuses a step on a run that
someone else changed in between: error messages throw a `PayAndCollectError`.

## Matching

[Matching](https://developers.twinfield.com/documentation/api/miscellaneous/matching/) (afletteren) links existing
transaction lines with each other, e.g. a sales invoice and its payment: fully, partly, or with a discount, write-off
or exchange rate difference:

```ts
import { MatchCode } from '@solvebeam/twinfield';

const matching = twinfield.company('1000').matching;

await matching.match({
	matchCode: MatchCode.Customers,
	matchDate: '2026-11-10',
	lines: [
		{ dayBook: 'KAS', number: 202600014, line: 2 },
		{ dayBook: 'VRK', number: 202600070, line: 1, writeOff: { type: 'discount', amount: '2.00' } },
	],
});
await matching.undo('DEB', '1000', 12); // the match number is in browse data and the audit trail

for await (const event of matching.auditTrailSince('2026-11-01T00:00:00Z')) {
	console.log(event.eventType, event.matchNumber, event.lines);
}
```

A `TransactionLineReference` from browse data can be a line as it is. An unknown match number throws a
`MatchNotFoundError`, other refusals a `MatchingError`.

## VAT codes

[VAT codes](https://developers.twinfield.com/documentation/api/master-data/vat/) with their percentages over time and
the accounts the VAT is posted on:

```ts
import { vatCodeInput, vatOn, withNewVatPercentage } from '@solvebeam/twinfield';

const vatCodes = twinfield.company('1000').vatCodes;

for await (const summary of vatCodes.search().vatType('sales')) console.log(summary.code, summary.name);

const vh = await vatCodes.get('VH');
vatOn(vh, '100.00', '2026-03-15'); // '21.00', with the percentage of that date

// A new rate from 1 January, with the accounts of the current one:
await vatCodes.save(withNewVatPercentage(vatCodeInput(vh), { from: '2027-01-01', percentage: '22' }));

await vatCodes.create({
	code: 'VL',
	name: 'BTW laag',
	type: 'sales',
	percentages: [
		{
			from: '2019-01-01',
			percentage: '9',
			accounts: [{ generalLedgerAccount: '1531', vatGroup: { country: 'NL', group: 'NL1B' } }],
		},
	],
});
await vatCodes.delete('VL'); // 'deleted', or 'hidden' when it is in use

// The REST API: GUIDs, translations and invoice texts.
const page = await vatCodes.searchDetails('V*').type('sales').orderByCode().get();
```

Percentages are strings without trailing zeros (`'21'`, `'5.5'`); `applyPercentage()` calculates exactly, rounded
half away from zero to cents. Twinfield replaces all percentages on save, so send them all: `vatCodeInput()` gives
them for a VAT code you read.

## VAT returns

[Declarations](https://developers.twinfield.com/documentation/api/miscellaneous/declarations/): VAT, ICT and tax
group returns. List them, download them as XBRL or XML, get the payment reference, and set their status:

```ts
import { DeclarationType } from '@solvebeam/twinfield';

const declarations = twinfield.company('1000').declarations;

for (const declaration of await declarations.list({ year: 2026 })) {
	console.log(declaration.id, declaration.name, declaration.status.step);

	if (declaration.type === DeclarationType.VatTurnover) {
		const xbrl = await declarations.vatReturnXbrl(declaration.id); // a standalone XML document
		const reference = await declarations.vatReturnPaymentReference(declaration.id); // or null
	}
}

await declarations.setToSent(2909);
const all = await declarations.allForOrganisation(); // every company the user has access to
```

Twinfield's error messages throw a `DeclarationError` with the messages and their codes, e.g. `InvalidDocumentType`
for the payment reference of an ICT return; an unknown document ID throws a `ClassicServiceFaultError`.

## Articles

[Articles](https://developers.twinfield.com/documentation/api/master-data/articles/) (items) of the classic
invoicing module, with their sub-articles: the article has the VAT code and what may be changed on the invoice, the
sub-articles the prices and revenue accounts. They are not the sales articles of the REST API.

```ts
import { subArticleInput } from '@solvebeam/twinfield';

const articles = twinfield.company('1000').articles;

for await (const summary of articles.search('BIKE*').articleVat('exclusive')) console.log(summary.code);

await articles.create({
	code: 'BIKE',
	name: 'Bike summer edition',
	vatCode: 'VH',
	unitNameSingular: 'Piece',
	unitNamePlural: 'Pieces',
	subArticles: [
		{ code: 'BIKE.L', name: "Lady's bike", generalLedgerAccount: '8050', unitPriceExcl: '750.00' },
		{ code: 'BIKE.M', name: "Man's bike", generalLedgerAccount: '8051', unitPriceExcl: '760.00' },
	],
});

const bike = await articles.get('BIKE');
const [lady] = bike.subArticles;
await articles.update('BIKE', {
	subArticles: [{ ...subArticleInput(lady), unitPriceExcl: '799.00', unitPriceInc: null }],
	removeSubArticles: ['BIKE.M'],
});
await articles.delete('BIKE'); // 'deleted', or 'hidden' when an invoice uses it
```

`update()` keeps the sub-articles you leave out; one with the code of a deleted sub-article recovers it. Set the
price excluding or including VAT: Twinfield calculates the other.

## Sales invoices

[Sales invoices](https://developers.twinfield.com/documentation/api/transaction-data/sales-invoices/) of the classic invoicing
module. A concept invoice can be changed; a final invoice is booked as a sales transaction and can no longer be
changed.

```ts
const invoices = twinfield.company('1000').salesInvoices;

for await (const type of invoices.invoiceTypes()) console.log(type.code, type.name);

const concept = await invoices.create({
	invoiceType: 'FACTUUR',
	customer: '1000',
	paymentMethod: 'bank',
	lines: [
		{ article: 'BIKE', subArticle: 'BIKE.L', quantity: 2 },
		{ article: '0', description: 'Delivery', unitPriceExcl: '25.00', vatCode: 'VH', dim1: '8020' },
	],
});
console.log(concept.invoiceNumber, concept.totals.valueInc);

const calculation = await invoices.calculate({
	invoiceType: 'FACTUUR',
	customer: '1000',
	lines: [{ article: 'BIKE' }],
});
await invoices.update('FACTUUR', concept.invoiceNumber, { footerText: 'Thank you!' });

const invoice = await invoices.finalize('FACTUUR', concept.invoiceNumber);
const transaction = await invoices.salesTransaction(invoice); // the booked VRK transaction
```

`update()` keeps the lines you leave out of the changes; `lines` replaces them all. A line without `id` gets the
next free line number. Article `0` (or `-`) is a one-off line with its own description and revenue account.

## Sales articles

[Sales articles](https://api.accounting.twinfield.com/Api/swagger/ui/index#!/Sales32Articles) of the REST API:
products and services with a price, VAT code and revenue account, by GUID. Prices have four decimals. They are a
separate list from the articles of the classic invoicing module above.

```ts
import { salesArticleInput } from '@solvebeam/twinfield';

const articles = twinfield.company('1000').salesArticles;

for await (const article of articles.search('Bike*').inCulture('nl-NL')) {
	console.log(article.name, article.netPrice);
}

const bike = await articles.create({
	name: 'Bike',
	vatCodeId,
	code: 'BIKE',
	netPrice: '825',
	translations: { 'en-GB': 'Bike' },
});
await articles.update(bike.id, { grossPrice: '998.25' }); // reads first; replaces the net price

const current = await articles.get(bike.id);
// VersionConflictError when it changed since the read
const saved = await articles.save({ ...salesArticleInput(current), name: 'City bike' });
await articles.delete(saved.id, saved.version);

const file = await articles.export('xlsx');
const rows = await articles.import(csv);
const cultures = await articles.cultures(); // en-GB, nl-NL, …
```

Set the net or the gross price: Twinfield calculates the other with the VAT code.

## Currencies

[Currencies](https://developers.twinfield.com/documentation/api/master-data/currencies/) of the company with their
exchange rates. Rates are strings without trailing zeros (`'1.085'`).

```ts
import { currencyRateOn, latestCurrencyRate } from '@solvebeam/twinfield';

const currencies = twinfield.company('1000').currencies;

for await (const summary of currencies.search()) console.log(summary.code, summary.name);

const usd = await currencies.get('USD');
console.log(currencyRateOn(usd, '2026-03-15')?.rate, latestCurrencyRate(usd)?.startDate);

await currencies.create({
	code: 'GBP',
	name: 'Pound sterling',
	shortName: '£',
	rates: [{ startDate: '2026-01-01', rate: '0.8650' }],
});
await currencies.update('USD', {
	rates: [{ startDate: '2026-10-01', rate: '1.1' }],
	removeRates: ['2026-07-01'],
});
await currencies.delete('GBP');
```

Twinfield has no read for currencies, and saving an unknown code creates it. So `get()`, `update()` and `delete()`
first check in the Finder that the code exists, and `create()` that it does not. `update()` keeps the rates you
leave out.

## Rates

[Rates](https://developers.twinfield.com/documentation/api/master-data/rates/) of Time & Expenses: the cost
(internal) and selling (external) price of an hour or of a quantity such as a kilometre, per date range. Prices are
strings with four decimals (`'0.1500'`).

```ts
import { latestRatePrice, ratePriceOn } from '@solvebeam/twinfield';

const rates = twinfield.company('1000').rates;

for await (const summary of rates.search().rateType('quantity')) console.log(summary.code, summary.name);

const consult = await rates.get('CONSULT');
console.log(ratePriceOn(consult, '2026-03-15')?.external, latestRatePrice(consult).from);

await rates.create({
	code: 'KM',
	name: 'Kilometres',
	type: 'quantity',
	prices: [{ from: '2026-01-01', internal: '0.15', external: '0.23' }],
});
// The price without end date ends on 2026-06-30.
await rates.update('CONSULT', { newPrice: { from: '2026-07-01', internal: '60', external: '105' } });
await rates.update('KM', {
	removePrices: ['2026-01-01'],
	prices: [{ from: '2026-02-01', internal: '0.16', external: '0.23' }],
});
await rates.delete('KM'); // 'deleted', or 'hidden' when it is in use
```

`update()` keeps the prices you leave out and saves the prices you read with their line ID, so Twinfield changes
them instead of adding them again. Prices of a rate may not overlap.

## Users

[Users](https://developers.twinfield.com/documentation/api/master-data/users/) of the organisation: who may log in,
with which role, and to which companies. Users belong to the organisation, but Twinfield needs a company in the
request: any company works.

```ts
import { isUserDisabledAt, userHasAccessTo } from '@solvebeam/twinfield';

const users = twinfield.company('1000').users;

for (const summary of await users.list()) console.log(summary.code, summary.name);

const me = await users.current(); // the user of the access token
const jdoe = await users.get('JDOE');
console.log(jdoe.role.name, userHasAccessTo(jdoe, '1001'), isUserDisabledAt(jdoe, '2026-12-10'));

await users.create({
	code: 'JSMITH',
	name: 'Jane Smith',
	email: 'jane.smith@example.com',
	type: 'regular',
	culture: 'nl-NL',
	role: 'LVL1',
	companies: ['1000', '1001'],
	defaultCompany: '1000',
	invite: true,
});
await users.update('JDOE', { weekHours: 32, grantAccessTo: ['1002'], disabled: { from: '2027-01-01' } });
await users.delete('JDOE', { reason: 'noLongerOperative', comment: 'Left the company' }); // 'deleted' or 'hidden'
```

Only the settings you give are sent; `null` clears one. `update()` sends the current settings with the changes.
A new user can cost money: Twinfield charges per user, depending on the subscription and the role
(`acceptExtraCost`).

## Time entries

```ts
const timeEntries = twinfield.company('1000').timeEntries;

const entry = await timeEntries.save({
	type: 'direct', // or 'indirect', 'personal'
	user: 'JDOE',
	date: '2026-11-10',
	project: 'P0099',
	activity: 'A010',
	lines: [
		{ type: 'time', duration: 240, description: 'Deploy' },
		{ type: 'quantity', quantity: '1.5', rate: 'KM', billable: false },
	],
});
console.log(entry.timeLines[0]?.externalValue, entry.customer, entry.authoriser?.code);

const result = await timeEntries.saveMany([monday, tuesday]);
for (const failed of result.failed) console.log(failed.index, failed.message);
```

`save()` gives the entry back with the values, rates, customer and authoriser that Twinfield added. `saveMany()` sends
all entries in one request; Twinfield saves the valid ones, and the result says per input which. The XML web services
have no read or delete for time entries.

## Reporting structures

```ts
import { addHierarchyNode, changeHierarchyNode, findHierarchyNode, hierarchyTree } from '@solvebeam/twinfield';

const hierarchies = twinfield.company('1000').hierarchies;

for await (const summary of hierarchies.search()) console.log(summary.code, summary.name);
const nodes = await hierarchies.searchNodes('RGS', 'BIVA*').toArray();

const rgs = await hierarchies.get('RGS');
console.log(hierarchyTree(rgs).join('\n'));

const node = findHierarchyNode(rgs, 'A1');
if (node) await hierarchies.bind(node, [{ type: 'BAS', code: '1110', balanceType: 'debit' }]);

let input = addHierarchyNode({ code: 'MGMT', name: 'Management report' }, { code: 'C', name: 'Costs' });
input = addHierarchyNode(input, { code: 'C1', name: 'Staff', accounts: [{ type: 'PNL', code: '4000' }] }, 'C');
await hierarchies.save({ ...input, accessRights: [{ type: 'edit', userCode: 'SUPER' }, { type: 'use' }] });

await hierarchies.update('MGMT', (input) => changeHierarchyNode(input, 'C', (node) => ({ ...node, name: 'Expenses' })));
await hierarchies.hide('MGMT');
```

Reporting structures (`hierarchies.asmx`) belong to the organisation, the accounts bound to their nodes to a company:
`get()`, `bind()` and `unbind()` work on the accounts of the company of the client. `save()` replaces the whole
structure; `update()` reads it first, so the nodes keep their IDs and Twinfield refuses the save (`Touched`) when
someone else changed it in the meantime. Refusals are thrown as `HierarchyError`, with the messages per node.

## Bank feeds

```ts
const expiring = twinfield
	.company('1000')
	.bankFeeds.psd2()
	.inAllCompanies()
	.expiresBetween(null, '2026-12-31T00:00:00Z');

for await (const feed of expiring) console.log(feed.account.iban, feed.account.companyCode, 'expires', feed.expiresOn);
```

The PSD2 feeds of the REST API are read-only (scope `readBankAccounts`): the consent of the bank to send the
transactions of an account, and until when it is valid. Without `inAllCompanies()` you get the feeds of the company
of the client. Moments are a `Date` or an ISO string with a time zone; the feeds give them in UTC.

## Ledger accounts (REST)

```ts
const ledgerAccounts = twinfield.company('1000').ledgerAccounts;

for await (const account of ledgerAccounts.search('80*').types('profitAndLoss').orderByCode()) {
	console.log(account.id, account.code, account.name, account.subAnalysis);
}

const account = await ledgerAccounts.get('71106920-53fc-46d6-9e7f-f6d388454455');
```

The ledger accounts of the REST API are read-only: the general ledger accounts and other dimensions (`debtor`,
`creditor`, `costCenter`, …) with their GUIDs. Use them to turn the GUIDs of other REST endpoints, such as the
account of a VAT code or a budget line, into codes. For everything else use `balanceSheetAccounts` and
`profitAndLossAccounts`.

## Posting rules (REST)

```ts
const rules = twinfield.company('1000').postingRules.modifiedSince('2000-01-01T00:00:00Z');

for await (const rule of rules) console.log(rule.type, rule.accountId, rule.amount, rule.lines.length);
```

The posting rules of the customers and suppliers on the REST API are read-only (scope `readCustomers` or
`readSuppliers`). Twinfield requires a moment; use one long ago for all rules. The references are GUIDs: turn them
into codes with `ledgerAccounts`. The posting rules of one customer or supplier are also on `customers.get()`.

## Deleted transactions and blocked values

```ts
const company = twinfield.company('1000');

for (const { dayBook, number, reason } of await company.deletedTransactions.list({ from: '2026-11-01' })) {
	console.log(dayBook, number, reason);
}

await company.transactionBlockedValues.register('INK', 202600021, 1, '2000.00');
await company.transactionBlockedValues.unregister('INK', 202600021, 1);
```

## Command & Query web services

For services that have no resource yet, `query()` and `process()` send a query or command. Give the fields in
the order of the service's WSDL; `Nil` sends an explicitly empty field:

```ts
const result = await company.query('PeriodService', { type: 'GetYears' }, 'GetYearsResult');
result.ints('Years');

await company.process('PeriodService', { type: 'ClosePeriod', fields: { PeriodNumber: 1, Year: 2025 } });
```

## Errors

Every error extends `TwinfieldError`:

| Error                              | When                                                                                                                                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `OAuthError`                       | The identity provider refused a request. `error === 'invalid_grant'` means the user has to log in again.                                       |
| `AccessDeniedError`                | HTTP 401 or 403, e.g. an invalid token or a missing REST scope. `wwwAuthenticate` holds the challenge.                                         |
| `RateLimitExceededError`           | HTTP 429. Has `retryAfterSeconds`, `rateLimit` and `concurrencyLimitExceeded`.                                                                 |
| `SoapFaultError`                   | A SOAP fault.                                                                                                                                  |
| `ClassicServiceFaultError`         | A SOAP fault with `errorCode` (see `ErrorCode`), `errorMessage` and `source`.                                                                  |
| `CommandQueryFaultError`           | A SOAP fault with `type`, `errorCode` and `errorMessage`.                                                                                      |
| `FinderError`                      | A Finder search returned error messages (`messages`, with a `code` from `FinderErrorCode`).                                                    |
| `ProcessXmlError`                  | Twinfield did not process (all of) a ProcessXml request. `result` has the response and its messages.                                           |
| `OfficeNotFoundError`              | The office does not exist, or the user has no access to it.                                                                                    |
| `PeriodNotFoundError`              | The year does not exist, or has no period with this number.                                                                                    |
| `BankBookNotFoundError`            | The bank book does not exist. `CashBookNotFoundError` for cash books.                                                                          |
| `BankBookAlreadyExistsError`       | `create()` with a code that is in use. `CashBookAlreadyExistsError` for cash books.                                                            |
| `BudgetNotFoundError`              | `totals()` for a budget code that does not exist.                                                                                              |
| `DimensionNotFoundError`           | The customer, supplier, account, cost center, project, activity or classic fixed asset does not exist, or its code is outside the code format. |
| `DimensionAlreadyExistsError`      | `create()` of a dimension with a code that is in use.                                                                                          |
| `DimensionTypeNotFoundError`       | The dimension type does not exist.                                                                                                             |
| `DimensionGroupNotFoundError`      | The dimension group does not exist or is deleted.                                                                                              |
| `DimensionGroupAlreadyExistsError` | `create()` of a dimension group with a code that is in use.                                                                                    |
| `TransactionNotFoundError`         | The transaction does not exist, its day book does not exist, or it was deleted (`deleted`). Also for reversals and spreads.                    |
| `RestError`                        | The REST API refused a request; `status` and `body` say why. Subclasses below.                                                                 |
| `NotFoundError`                    | HTTP 404 from the REST API: the budget, line or template does not exist.                                                                       |
| `ValidationError`                  | HTTP 400 or 422 from the REST API: invalid parameters or data.                                                                                 |
| `VersionConflictError`             | HTTP 412 from the REST API: the resource changed since you read it.                                                                            |
| `CompanyError`                     | The client has no company where one is needed, or the company is of another organisation.                                                      |
| `UnexpectedResponseError`          | Twinfield sent something the SDK cannot read.                                                                                                  |

`twinfield.lastRateLimit` holds the `X-RateLimit-*` headers of the last response.

## Custom `fetch`

`OAuthClient` and `Twinfield` take a `fetch` option, for logging, retries, proxies or tests.

### Retrying on rate limits

```ts
import { rateLimitRetryFetch, Twinfield } from '@solvebeam/twinfield';

const twinfield = new Twinfield({ tokens, fetch: rateLimitRetryFetch() });
const patient = new Twinfield({ tokens, fetch: rateLimitRetryFetch(myFetch, { maxAttempts: 8, maxWaitSeconds: 600 }) });
```

`rateLimitRetryFetch()` wraps a `fetch` (default the global one). On HTTP 429 it waits and sends the request again,
with the backoff Twinfield recommends: first `Retry-After` (1 second without it), then double on every next attempt.
That is safe for every request, also one that creates something: Twinfield does not process a request it answers
with 429. By default a request is sent at most 5 times and waits at most 120 seconds in total; after that the 429 is
returned, so the SDK throws `RateLimitExceededError`. Other errors are never retried, and aborting the signal of a
request stops the wait.

## Examples

- [`examples/cloudflare-worker`](examples/cloudflare-worker): log in, store the refresh token in KV, and list
  the offices.
- [`examples/node`](examples/node): `npx twf login`, then `npm run offices`.

## Development

```sh
npm install
npm run lint            # Biome: formatting and lint rules, some type-aware
npm run typecheck
npm test                # Vitest, with a mocked fetch and XML fixtures
npm run test:coverage   # the same, fails below the coverage thresholds in vitest.config.ts
npm run build
npm run check:package   # publint and attw: are the exports and types right for users of the package?
npm run smoke       # runs the build; also: bun scripts/smoke.mjs, deno run scripts/smoke.mjs
```

The tests read the recorded SOAP and REST responses from
[`@solvebeam/twinfield-fixtures`](https://github.com/solvebeam/twinfield-fixtures), and the browse definitions from
[`@solvebeam/twinfield-browse-definitions`](https://github.com/solvebeam/twinfield-browse-definitions); twinfield-php
uses both too.
New fixtures are recorded and anonymized with twinfield-php, released in twinfield-fixtures, and then updated here.

## License

MIT
