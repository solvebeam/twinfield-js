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

# API design: phase 2 (company context, ProcessXml, offices, Finder)

## API

```ts
const company = twinfield.company('1000'); // or an office, or { organisation, code }
company.companyCode; // '1000'
await company.companyId(); // GUID, from the office list, looked up once
await company.companyReference(); // { organisation, code }
twinfield.withoutCompany();

const result = await company.processXml('<read><type>office</type><code>1000</code></read>');
result.reader().string('name'); // strict, with paths in errors
result.messages(); // [{ type: 'error' | 'warning', text, path, node }]

await twinfield.offices.get('1000'); // Office, or OfficeNotFoundError
await twinfield.offices.find('1000'); // Office | undefined
await company.offices.current();

CodeNameSearch.forCompany(query, (row, index, company) => …).inAllCompanies().modifiedSince('2026-01-01');
```

## Decisions

- **`company()` is synchronous and returns a new client.** The organisation of an office passed to it is checked
  against the access token on the first call, because the session is only available asynchronously.
- **Clients from one `new Twinfield()` share state**: the token provider, the HTTP client, the company GUIDs and
  `lastRateLimit`. A GUID lookup is shared by concurrent callers, as the token refresh is.
- **Resources and the Finder get the `Twinfield` client**, as in PHP, through `import type`, so there is no import
  cycle at runtime. `FinderTransport` is gone.
- **ProcessXml responses are parsed into an `XmlNode` tree** (fast-xml-parser with `preserveOrder`), because
  Workers have no DOM and messages need attributes and element order. `XmlReader` is the strict reader of PHP's
  `XmlElement`, and public, because JS users have no XPath to fall back on.
- **Dates are ISO 8601 strings without time zone** (`2026-01-31T09:30:00`). Twinfield sends local times without a
  zone; a `Date` would invent one. `modifiedSince()` takes the same format.
- **Amounts are strings with two decimals** (`'12.50'`) until an `Amount` type comes with the transactions.
- **Settings that are not set are `null`** in the data objects, as in PHP, so they keep their key in JSON. Methods
  that may find nothing return `undefined` (`find()`).
- **Enums are string unions** (`OfficeType`) or `as const` objects when callers need the names (`OfficeField`,
  `FinderErrorCode`). Unknown values are refused, as in PHP, so a change at Twinfield shows up as an error.
- **Errors**: invalid arguments are `TypeError` or `RangeError`; `CompanyError` replaces PHP's `LogicException`
  and `InvalidArgumentException` for a missing or wrong company.
- **Numeric character references (`&#233;`) are decoded** in SOAP and ProcessXml responses.

# API design: phase 3 (Command & Query web services, periods)

## API

```ts
const result = await company.query('PeriodService', { type: 'GetPeriods', fields: { Year: 2025 } }, 'GetPeriodsResult');
result.list('Periods', 'Period').map((period) => period.int('Number'));
await company.process('PeriodService', { type: 'ClosePeriod', fields: { PeriodNumber: 1, Year: 2025 } });

const periods = company.periods;
await periods.years();
await periods.list(2025); // PeriodDetails[]
await periods.get('2025/01'); // or periodOf(2025, 1); PeriodNotFoundError
await periods.close('2025/01');
```

## Decisions

- **A query or command is a plain object** `{ type, fields }`. Object keys keep their insertion order (field
  names are never integer-like), so the WSDL order the WCF services demand is the order you write.
- **`Nil` is a symbol**; `undefined` and `null` leave a field out. Numbers must be safe integers: decimals and
  amounts go as strings, so no float ever reaches Twinfield. Dates go as `yyyy-mm-ddThh:mm:ss` strings.
- **The SOAP client sends a whole envelope when asked**, and `exchange()` accepts an empty `<s:Body/>` (the
  answer to a command) and returns the XML as received. The SOAP parser drops attributes, so the query result
  is parsed again into an `XmlNode` tree for `i:type` and `i:nil`.
- **`i:type` and `i:nil` are read by namespace**, not by prefix: WCF chooses the prefixes.
- **The `SOAPAction` of Command & Query is quoted**, as PHP and WCF send it.
- **`Period` is plain data** `{ year, number }` with functions around it, like the other data objects. The
  resource methods also take `'2025/01'`.
- **Resource methods are `async`**, also those that only check their arguments, so every error is a rejection.

# API design: phase 4 (bank books, cash books, deleted transactions, blocked values)

## API

```ts
const company = twinfield.company('1000');

await company.bankBooks.search('ING*').get(); // BankBookSummary: { company, code, name }
await company.bankBooks.get('ING'); // BankBook; BankBookNotFoundError
await company.bankBooks.create({ code: 'ABN', name: 'ABN AMRO', bankAccount: { iban: 'NL…' } });
await company.bankBooks.update('ING', { name: 'ING zakelijk', shortName: null });
await company.cashBooks.update('KAS', { generalLedgerAccount: '1000' });

await company.deletedTransactions.list({ dayBook: 'BNK', from: '2026-11-01', to: '2026-11-30' });
await company.transactionBlockedValues.register('INK', 202600021, 1, '2000.00');
```

## Decisions

- **Input is a plain object, not an immutable builder.** PHP has `BankBookInput::edit()` with `with…()`
  methods; in JS a partial object says the same: `update(code, changes)` keeps what is left out (`undefined`)
  and removes what is `null`. `''` counts as `null`, as Twinfield stores no empty strings.
- **`update()` reads first and sends only the commands for changed values**, as in PHP, so an unchanged ledger
  account or account number never triggers a "may not be changed" fault. A bank account change merges with the
  current account; `changeBankAccount()` replaces it.
- **Checks run where a value is sent**: the code (`[A-Z0-9_+-]{1,16}`), the IBAN check digit, BIC and country,
  amounts with at most two decimals. IBAN, BIC and country are stored in capitals, the IBAN without spaces. The
  checks are internal functions, not value classes.
- **Only not-found and already-exists get their own error**, and only for a fault of the right service type;
  other faults stay `CommandQueryFaultError` with an `as const` fault code object per service.
- **Search results share `CodeNameSummary`** `{ company, code, name }`, so the coming code-name resources need
  no summary type of their own.
- **Deleted transactions take `yyyy-mm-dd` dates**, sent at midnight: Twinfield ignores the time. The company
  code goes in the request (Twinfield reads it there), so `CompanyError` is thrown before sending without one.

# API design: phase 5 (budgets, electronic bank statements)

## API

```ts
const company = twinfield.company('1000');

await company.budgets.search().get(); // BudgetSummary
await company.budgets.totals('001', 2025, { by: 'project', periods: { from: 1, to: 6 }, transactions: 'final' });

await company.electronicBankStatements.list('2026-11-01', '2026-11-30'); // BankStatement[]
await company.electronicBankStatements.listByCreationDate({ from: '2026-11-08T06:00:00' });
await company.electronicBankStatements.create({ iban: 'NL…', lines: [{ debitCredit: 'credit', value: '10.00' }] });
await company.electronicBankStatements.createMany([a, b]); // ElectronicBankStatementImport[]
```

## Decisions

- **Options objects instead of immutable query builders.** PHP's `BudgetTotalsQuery` (`periods()`,
  `generalLedgerAccounts()`, `finalOnly()`, …, `byProfitAndLoss()`) becomes one options object with `by`; a range
  is `{ from, to }` or one code. The result is a plain `BudgetTotal[]` instead of `BudgetTotals` with filter
  methods: `Array.prototype.filter` does that.
- **Budget amounts stay exact decimal strings** (`-15000.0000`): budgets can have more than two decimals.
- **Only the Command & Query part of budgets.** Budget lines, copying, spreading, import and export are REST only
  and wait for the REST client.
- **A statement input is a plain object** with exactly one of `iban`, `account` and `bankBook`, instead of
  `forIban()`/`forAccount()`/`forBankBook()`; lines say `debitCredit: 'credit' | 'debit'` instead of
  `receive()`/`pay()`, the same words the response uses. The checks are the same as in PHP: value more than zero,
  text lengths, contra IBAN or account, and with both balances the lines must add up (in cents, as `bigint`).
- **`createMany()` gives a discriminated union** per input (`status: 'created' | 'failed'`), with the messages
  inside that statement; `create()` throws `ProcessXmlError` like other ProcessXml calls.
- **`elementWithAttributes()`** builds ProcessXml requests with attributes, next to `element()`.
- **Amounts with leading zeros** (`-025.1800`, seen in bank statements) are normalised to `-25.18`.

# API design: phase 6 (REST client, budgets on the REST API)

## API

```ts
const company = twinfield.company('1000');

await company.rest('GET', '/organisations/{organisationId}/companies/{companyId}/budgeting/budgets', {
	query: { searchPattern: '20*' },
}); // RestResponse: json(), jsonList(), text(), bytes()

for await (const budget of company.budgets.list('20*')) console.log(budget.id);
await company.budgets.createLine(
	id,
	{ period: '2027/01', unitOfMeasure: 'monetary', generalLedgerAccountId },
	'1000.00',
);
await company.budgets.import(csv); // FormData upload
await company.spreadingTemplates.create('SEASON', 'Season', [{ period: 1, weight: 2 }]);
```

## Decisions

- **One `fetch`, one rate-limit record.** The REST client shares the injected `fetch` and `lastRateLimit` with the
  SOAP client, and throws the same `AccessDeniedError` (with a hint about scopes) and `RateLimitExceededError`.
- **No floats in request bodies.** A plain number must be a safe integer; decimals go as `jsonNumber('1000.10')`
  and are written with exactly their digits. Reading, `JsonReader.decimal()` gives the shortest string of the
  double, which is exact for the up to 15 digits Twinfield sends.
- **Uploads use the standard `FormData`**, which `fetch` turns into multipart with its own boundary, on every
  runtime; files come back as `Uint8Array`.
- **REST searches subclass `RestSearch`** with the filters of their endpoint and stay immutable: `with()` builds a
  new instance of the same subclass. Like `CodeNameSearch`: `get()`, `all()`, `toArray()` and `for await`.
- **Budget lines take one key object** (`{ period, unitOfMeasure, generalLedgerAccountId, costCenterId?,
  projectId? }`) instead of a `BudgetLineKey` class; the same checks (GUIDs, a project needs a cost center).
- **`budgets.update()` reads first**: the REST API replaces name, description and system periods together, so
  what you leave out is kept, as with bank books.
- **Timestamps are ISO strings in UTC**; a missing `Z` (the REST API is not consistent) is added.

# API design: phase 7 (dimensions: accounts, cost centers, projects and activities)

## API

```ts
const company = twinfield.company('1000');

await company.profitAndLossAccounts.create({
	code: '8010',
	name: 'Revenue',
	childValidations: [dimensionTypeValidation('KPL')],
});
await company.balanceSheetAccounts.update('1300', { matchable: true });
await company.costCenters.create({ code: '200', name: 'Marketing' });
await company.projects.update('P0001', { validTill: '2026-12-31', customer: { code: '1010', change: 'disallow' } });
await company.activities.delete('A002'); // 'deleted' | 'hidden'
```

## Decisions

- **One `DimensionRequests` for every type**, as in PHP: read, save, delete (status `deleted`) and activate
  (status `active`). Later dimension types (customers, suppliers, fixed assets) build on it.
- **Not found is decided by structure**: one error on `dimension/code` and no `uid`, never by the message, which
  is in the language of the user. A code outside the code format is also "not found".
- **`create()` reads first** and throws `DimensionAlreadyExistsError`, so it never overwrites; `save()` is the
  single request that creates or replaces.
- **`update(code, changes)` reads first**, as with bank books, and sends every current value with the changes, like
  `edit()` in PHP. General ledger accounts only send what is set on create; child validations and groups are sent
  as a whole once set, and left out when they are empty (Twinfield omits them then).
- **Time & expenses settings are flat** on `Project` and `Activity` (`project.customer`), instead of in a
  `projects` object named after the XML element. A setting takes `'1010'`, `{ code, change }` or `null` for
  inherit; the complete `<projects>` element is always sent, so settings that are not set are inherited.
- **Status `hide` reads as `'hidden'`**, the same word as the delete result.
- **Projects and activities share one resource class**; they differ only in type and name length (80 and 40).

# API design: phase 8 (customers and suppliers)

## API

```ts
const company = twinfield.company('1000');

await company.customers.create({
	name: 'Example B.V.',
	financials: { dueDays: 30, meansOfPayment: 'paymentfile', payCode: 'SEPANLDD' },
	creditManagement: { creditLimit: '5000.00', sendReminder: 'email', reminderEmail: 'finance@example.com' },
	addresses: [{ type: 'invoice', default: true, city: 'Amsterdam', country: 'NL' }],
});
await company.suppliers.update('2000', { financials: { meansOfPayment: 'cheques' } });
for await (const change of company.customers.changes(new Date(Date.now() - 3_600_000))) console.log(change.id);
```

## Decisions

- **Input mirrors the read model**: `financials` and `creditManagement` are nested objects in both, so
  `update('1000', { financials: { dueDays: 14 } })` reads like the customer it changes. PHP's setters that set
  several elements at once (`directDebit()`, `creditTransfer()`, `cheques()`) become `meansOfPayment`, from which the
  SDK writes `payavailable`, and it clears the pay code for anything but a payment file.
- **`update()` sends every current value**, like `edit()` in PHP, and merges nested objects one level deep. A list
  you pass replaces the current one; an existing posting rule you leave out is sent with status `deleted`, as
  Twinfield only deletes a rule that way.
- **Addresses and bank accounts are sent whole**: a field you leave out is cleared, as in PHP. Existing ones keep
  their `id`, so a read object can be passed back as input.
- **A stored IBAN is sent as it is**: `update()` passes what Twinfield holds, which may no longer pass the check
  digits; a new or changed IBAN is checked.
- **Customers and suppliers share one `RelationResource`** with a small `RelationKind` (type, read, write, merge).
- **Email addresses follow Twinfield's rules** (`isValidEmailAddress()`), not the RFCs. `eInvoicingEmail` is not
  checked as one address: Twinfield keeps several there, separated by a comma.
- **The REST changes take a moment with a time zone** (a `Date` or an ISO string with `Z` or an offset), so the
  same call gives the same result on every machine.

# API design: phase 9 (dimension types and dimension groups)

## API

```ts
const company = twinfield.company('1000');

const type = await company.dimensionTypes.get('DEB');
matchesCodeMask(type.mask, '1010');
await company.dimensionTypes.update('DEB', { mask: '1[0-9][0-9][0-9][0-9]', addressLabels: { field6: 'IBAN' } });

await company.dimensionGroups.update('NL-CUSTOMERS', {
	add: [{ type: 'DEB', code: '1003' }],
	remove: [{ type: 'DEB', code: '1000' }],
});
```

## Decisions

- **`update(code, changes)` instead of `edit()`**: as for the other dimensions, `update()` reads first and sends
  every current value with the changes. Address labels merge per field; `null` or `''` removes a label.
- **Groups change with `add`, `remove` or `dimensions`**: `dimensions` replaces the list, then `remove` and `add`
  apply, so the common case (add or remove a few) needs no copy of the current list.
- **The code mask is a string** with two functions, `matchesCodeMask()` and `codeMaskRegExp()`, instead of a class:
  the read model stays plain data that `toEqual()` and `JSON.stringify()` handle.
- **Finder check before every group request** but `save()`: Twinfield creates a group for an unknown code, even in
  a read or a delete. A dimension type read cannot create one, so `get()` there is a single request, and an unknown
  type is recognised by its structure (one error on the root, financial level 0), not by the message.
- **`delete()` empties a group first** and checks both responses, as in PHP: Twinfield keeps the code of a deleted
  group on its dimensions otherwise.

# API design: phase 10 (fixed assets, REST API)

## API

```ts
const fixedAssets = twinfield.company('1000').fixedAssets;

const page = await fixedAssets.search('6*').status('active').asOf('2026/6').get();
const asset = await fixedAssets.get(page.items[0].id);
const fiscal = asset.depreciationSettings.find((settings) => settings.regime === 'fiscal');
```

## Decisions

- **Only the new module in this phase**: it is read-only and on the REST API, like the budgets of phase 6. The
  classic module (`AST`, XML web services, with asset methods) is a separate phase.
- **`FixedAssetRegime`**, not `Regime`: the budgets of the SOAP API export a `Regime` with other (capitalised)
  values.
- **Values as plain data**: periods as `Period`, dates as `yyyy-mm-dd`, amounts and lifetimes as exact strings.
  Free texts are a tuple of five; current period numbers and stop values are keyed by regime.
- **Report status without following the redirect**: the status endpoint answers 303 when the report is ready.
  `fetch` would follow it to the download, so the request uses `redirect: 'manual'`, which the REST client now
  supports. A browser hides the redirect (status 0); both count as ready.

# API design: phase 11 (classic fixed assets and asset methods)

## API

```ts
const company = twinfield.company('1000');

await company.classicAssetMethods.update('MACHINE', {
	calculation: { method: 'reducingBalance', percentage: '25' },
	profitLossAccounts: { depreciation: '4730' },
});
await company.classicFixedAssets.update('60010', { residualValue: '1000.00', freeTexts: { 2: 'Blue' } });
```

## Decisions

- **`classic…` names**, as in PHP: `twinfield.fixedAssets` is the new module, and the two share no data.
- **The calculation of an asset method is one discriminated union**: `{ method: 'linear', periods }` or
  `{ method: 'reducingBalance', percentage }`, so a linear method without periods cannot be written. The read model
  keeps the three fields Twinfield returns.
- **Asset method input mirrors the read model** (`balanceAccounts`, `profitLossAccounts`, `freeTexts` by id);
  `update()` merges per account and per field, and sends every value, as Twinfield clears unsent accounts.
- **`update()` of a fixed asset sends only the changes**, as Twinfield keeps the elements it does not get; it reads
  first to check the asset exists and that no change touches a locked setting. PHP's `edit()` resends every value
  instead, which needs the locked fields left out; sending only the changes makes that unnecessary.
- **A locked change throws `ClassicFixedAssetLockedError`** (a `TwinfieldError`) before anything is sent.
- **Saving an asset method reads it back**, as in PHP: the save response has no `inuse`.

# API design: phase 12 (journal, sales and purchase transactions)

## API

```ts
const sales = twinfield.company('1000').salesTransactions;

const invoice = await sales.create({
	dayBook: 'VRK',
	customer: '1000',
	invoiceNumber: '2026-0042',
	date: '2026-11-09',
	dueDate: '2026-12-09',
	lines: [{ dim1: '8000', value: '100.00', vatCode: 'VH', vatValue: '21.00' }],
});
await sales.update('VRK', invoice.number, { paymentReference: '2026-0042' });
const result = await sales.saveMany([input1, input2]); // result.saved, result.failed
```

## Decisions

- **Inputs are plain objects** instead of PHP's immutable builders. `revenue()`, `expense()`, `debit()` and
  `credit()` become lines: a sales or purchase line without `debitCredit` takes the side of an invoice line, a
  journal line needs it. The builder helpers `customer()`, `costCenter()` and `project()` are `dim2` and `dim3`.
- **The SDK calculates the total line** of a sales or purchase transaction from the lines (with the VAT amounts of
  the detail lines, or the VAT lines when there are any), as PHP does, and checks that a journal balances.
- **`update(dayBook, number, changes)`** reads first and merges, like the other resources; `lines` and `vatLines`
  replace all lines. `journalTransactionToInput()` and friends are PHP's `edit()`, for `save()`.
- **Read models are flat**: the header values are on the transaction (`transaction.number`), with PHP's shortcuts as
  values (`debit`, `credit`, `value`, `creditNote`, `paid`, `customer`, `supplier`).
- **Amounts are strings**, summed in cents with `bigint`; no `Amount` class.
- **Negative line amounts are sent as they are**: PHP refuses them except for lines read back, because imported
  invoices have negative discount lines. A plain object cannot tell those apart, so the SDK accepts them.
- **No `VatCode` object for lines**: PHP calculates the VAT amount from a `VatCode` read model, which the SDK does not
  have yet; give `vatValue`.
- **`DebitCreditSide`**, because `DebitCredit` is already the pair of accounts of an office.

# API design: phase 13 (bank, cash, reversal and spread transactions)

## API

```ts
const company = twinfield.company('1000');

await company.cashTransactions.create({
	dayBook: 'KAS',
	account: '1000',
	date: '2026-11-03',
	lines: [{ debitCredit: 'credit', dim1: '8000', value: '41.32', vatCode: 'VH', vatValue: '8.68' }],
});
const reversal = await company.reversalTransactions.get('MEMO', 202600003); // { original, reversed, … }
await company.spreadTransactions.postProvisional('INK', 202600001, {
	intermediateAccount: '2500',
	lines: [{ lineId: 2, startPeriod: '2026/01', endPeriod: '2026/06' }],
});
```

## Decisions

- **Bank and cash share one model**, `StatementTransaction`; `BankTransaction` and `CashTransaction` are aliases,
  and their resources reuse `TransactionResource`. PHP's `receive()` and `pay()` are lines with `debitCredit`
  `credit` and `debit`, which is required, as in a journal.
- **`account` is the total line's `dim1`**; PHP's `forBankBook()` is `account: bankBook.generalLedgerAccount`.
- **The closing balance is calculated** from `startValue` and the lines, as in PHP; without `startValue` both are
  left out.
- **One `postFinal()` and `postProvisional()` per spread**: settings with `lines` choose the `…bylines` action,
  instead of PHP's four methods. The read settings have the same shape, so they can be sent again.
- **A missing original throws `TransactionNotFoundError`** for reversals and spreads too: one error, on
  `<original>`. PHP throws its generic ProcessXml exception there.
- **`TransactionReference` is a plain object**; `sameTransaction()` is PHP's `equals()`.
  `TransactionLineReference` came with browse data in phase 14.

# API design: phase 14 (browse data)

## API

```ts
const company = twinfield.company('1000');

const result = await company
	.browse(BrowseCode.GeneralLedgerDetailsV3) // a BrowseQuery, immutable
	.columns('fin.trs.head.code', 'fin.trs.head.number', 'fin.trs.line.valuesigned')
	.between('fin.trs.head.yearperiod', '2026/00', '2026/55')
	.equal('fin.trs.head.status', 'normal')
	.get(); // a BrowseResult: columns and rows
const amount = result.rows[0]?.amount('fin.trs.line.valuesigned'); // '-121.00'

const definition = await company.browseDefinitions.get('030_3'); // plain data
const fields = await company.browseDefinitions.fields();
```

## Decisions

- **`browse()` is a method, `browseDefinitions` a resource**, as in PHP. The query follows `FinderQuery`: a class
  with private state, every method returns a new query.
- **Rows are classes with typed readers**, like PHP's `BrowseRow`, because the type of a cell comes from the column
  header. The readers return what the rest of the SDK returns: amounts as strings with two decimals, dates as
  `yyyy-mm-dd`, periods as `Period`. A date and time is `yyyy-mm-ddThh:mm:ssZ`: unlike other responses, browse data
  is in UTC, so the string says so.
- **Misuse throws `TypeError`, a bad response `UnexpectedResponseError`**: an unknown field or a reader of the wrong
  type is a bug in the caller, an empty amount is Twinfield's.
- **Moments are a `Date` or an ISO string with time zone**: a moment without time zone could be read in two ways.
- **`BrowseDefinition` is plain data**: PHP's `criteria()` and `column()` are one array method each.
- **`<browsefields>` has no `result` attribute**, so `fields()` reads the text of the response itself;
  `processXmlString()` is now the shared first half of `twinfield.processXml()`.
- **`TransactionLineReference` is a plain object**, with `isDraftLine()`, `transactionOfLine()` and
  `sameTransactionLine()` for PHP's methods.
- **The definition files are test fixtures**: each one is read with `browseDefinitions.get()`, so a change by
  Twinfield shows up in the tests. They are not shipped; the README points to twinfield-php for them.

# API design: phase 15 (pay and collect)

## API

```ts
const payAndCollect = twinfield.company('1000').payAndCollect;

const { run } = await payAndCollect.create({ payType: 'SEPANLCT', payDate: '2026-11-12', period: '2026/11' });
let version = await payAndCollect.modify(run, { summaries: [{ id: 1, details: [{ id: 2, value: '50.00' }] }] });
version = await payAndCollect.authorise(run, version);
const runs = await payAndCollect.list(); // PayRunOverview[]
```

## Decisions

- **Plain objects instead of PHP's builders**: `PayRunInput` and `PayRunModification` are objects, as all other
  inputs. A modification names the summaries and details it changes; the SDK still sends every summary and detail of
  the run, with the current values for the rest, and checks the same rules as PHP.
- **A step takes the run and an optional version**: a `PayRun`, a `PayRunOverview`, or `{ payType, id }` with
  `{ touched, modified }` kept from an earlier step. Without a version the run must carry one.
- **`modified` is one string**, exactly as Twinfield sent it: PHP keeps a `DateTimeImmutable` and the original
  string, but only the string goes back.
- **Files are `Uint8Array`**: a payment file is usually SEPA XML, but bytes are what the service returns.
- **`SoapPayload` carries the response XML**, and `ResultReader.fromSoapPayload()` reads it in order and with
  `xsi:nil`: Pay & Collect is the first classic web service whose responses need that.
- **Misuse throws before sending**: an unknown summary or detail, a zero value or one over the original, and a
  negative discount throw a `RangeError`; empty codes and invalid dates a `TypeError`.

# API design: phase 16 (matching)

## API

```ts
const matching = twinfield.company('1000').matching;

await matching.match({ matchCode: MatchCode.Customers, matchDate: '2026-11-10', lines: [kas, invoice] });
await matching.undo('DEB', '1000', 12);
const events = await matching.auditTrail(new Date('2026-11-01T00:00:00Z')); // one page
for await (const event of matching.auditTrailSince('2026-11-01T00:00:00Z')) console.log(event.matchNumber);
```

## Decisions

- **`MatchInput` is a plain object** instead of PHP's builder; the checks are the same: at least two lines, no line
  twice, no zero match value or write-off.
- **A `TransactionLineReference` is a match line**: it has the same `dayBook`, `number` and `line`, and its `company`
  must be the company of the client. A draft line (number `-1`) is refused. PHP's `lineReference()` is not needed.
- **`MatchCode` is an `as const` object** with the codes, like `BrowseCode`; PHP's `dimensionType()` is
  `matchCodeDimensionType()`, which gives the standard dimension type code `undo()` takes.
- **The audit trail pages with an async generator**: `auditTrailSince()` repeats the inclusive `since` with the last
  `logTimestamp` and skips the events it already gave, as PHP does. Timestamps stay strings in UTC.
- **`undo()` reads the SOAP response with `ResultReader.fromSoapPayload()`**, as Pay & Collect does, for `xsi:nil`
  parameters.

# API design: phase 17 (VAT codes)

## API

```ts
const vatCodes = twinfield.company('1000').vatCodes;

const vh = await vatCodes.get('VH');
vatOn(vh, '100.00', '2026-03-15'); // '21.00'
await vatCodes.save(withNewVatPercentage(vatCodeInput(vh), { from: '2027-01-01', percentage: '22' }));
await vatCodes.update('VH', { name: 'BTW hoog' });
const details = await vatCodes.searchDetails('V*').type('sales').get(); // REST
```

## Decisions

- **Plain objects with functions** instead of PHP's methods: `vatPercentageOn()`, `latestVatPercentage()`,
  `vatOn()`, `vatCodeInput()` (PHP's `edit()`) and `withNewVatPercentage()` (PHP's `newPercentageFrom()`).
- **Percentages are normalised strings** (`'21'`, `'-100'`, at most 9 decimals) instead of a `Percentage` class;
  `applyPercentage()` calculates with bigint and rounds half away from zero to cents, as PHP does.
- **A VAT group is one `vatGroup` object** with country and group, or `null`: PHP's two nullable fields that must
  both be set or both be empty.
- **`update(code, changes)`** reads first and keeps what you leave out, as other resources do; `percentages`
  replaces all of them, because Twinfield replaces them on save.
- **The response has no office**: the company of a `VatCode` is the company of the request.
- **`vatType()` is on `CodeNameSearch`**, the Finder helper that waited for `VatCodeType`.

# API design: phase 18 (VAT returns)

## API

```ts
const declarations = twinfield.company('1000').declarations;

const returns = await declarations.list({ year: 2026, modifiedSince: '2026-10-01T00:00:00Z' });
const xbrl = await declarations.vatReturnXbrl(returns[0].id);
const reference = await declarations.vatReturnPaymentReference(returns[0].id); // string or null
await declarations.setToRejected(2909, 'Wrong period');
```

## Decisions

- **`list()` takes an options object** instead of PHP's named arguments; it picks one of the four
  GetRangeOfSummaries operations, as PHP does.
- **`modifiedSince` is a `Date` or an ISO string with `Z` or an offset**, like the matching audit trail; a time
  without zone is refused, because Twinfield would read it as UTC.
- **Downloads are standalone XML documents** with an XML declaration: the root of `<vatReturn>` with the namespaces
  it uses from the SOAP envelope declared on it, as PHP's `importNode()` does. Nothing of the SOAP response is left.
- **`DeclarationStatusStep` is a string union** (`created` … `authorized`) instead of PHP's int enum;
  `DeclarationType` is an `as const` object with the wire codes, like `MatchCode`.
- **Error messages throw a `DeclarationError`**, warnings and informational messages are ignored, as in PHP.

# API design: phase 19 (articles)

## API

```ts
const articles = twinfield.company('1000').articles;

await articles.create({ code: 'BIKE', name: 'Bike', subArticles: [{ name: 'Bike', generalLedgerAccount: '8050' }] });
const bike = await articles.get('BIKE');
await articles.update('BIKE', { name: 'Bicycle', removeSubArticles: [null] });
const subArticles = await articles.subArticles('BIKE'); // Finder SAR
```

## Decisions

- **Plain inputs**: `ArticleInput` and `SubArticleInput` are objects instead of PHP's immutable builders; the checks
  are the same (lengths, at least one sub-article, a code for each of several, a percentage only for a discount or
  premium).
- **A sub-article line has an optional `status`**: `deleted` deletes a saved sub-article, `active` recovers a deleted
  one. PHP keeps this in private entries; `update(code, { subArticles, removeSubArticles })` and `articleInput()` set
  it, as PHP's `subArticle()`, `removeSubArticle()` and `edit()` do.
- **`delete()` and `activate()` read first**: an `<article>` request creates an article that does not exist.
- **The ledger account and cost center are `NamedReference`s** instead of PHP's code and name fields.
- **`articleVat()` is on `CodeNameSearch`**, the Finder helper that waited for `ArticleVat`.

# API design: phase 20 (sales invoices)

## API

```ts
const invoices = twinfield.company('1000').salesInvoices;

const concept = await invoices.create({ invoiceType: 'FACTUUR', customer: '1000', lines: [{ article: 'BIKE' }] });
const calculation = await invoices.calculate({
	invoiceType: 'FACTUUR',
	customer: '1000',
	lines: [{ article: 'BIKE' }],
});
await invoices.update('FACTUUR', concept.invoiceNumber, { footerText: 'Thank you!' });
const invoice = await invoices.finalize('FACTUUR', concept.invoiceNumber);
const transaction = await invoices.salesTransaction(invoice);
for await (const type of invoices.invoiceTypes()) console.log(type.code);
```

## Decisions

- **Plain inputs**: `SalesInvoiceInput` and `SalesInvoiceLineInput` are objects instead of PHP's immutable builders;
  the checks are the same (at least one line, a description only for the one-off article, lengths, one price, a
  performance date only for services).
- **`update(type, number, changes)` reads once**: PHP reads the invoice for `edit()` and again in `save()`; here the
  read invoice is merged with the changes and saved. `lines` replaces all lines.
- **`PaymentMethod` has readable values**: the wire values `cashondelivery` and `da` are `cashOnDelivery` and
  `documentsAgainstAcceptance`.
- **Misuse throws `TypeError`** instead of PHP's `LogicException`: changing or finalizing a final invoice, creating
  an input with a number, and asking the sales transaction of a concept invoice.
- **`totals.vat` is computed** as `valueInc - valueExcl`, as PHP's `vat()` does.

# API design: phase 21 (sales articles)

## API

```ts
const articles = twinfield.company('1000').salesArticles;

const bike = await articles.create({ name: 'Bike', vatCodeId, code: 'BIKE', netPrice: '825' });
await articles.update(bike.id, { grossPrice: '998.25' });
await articles.save({ ...salesArticleInput(await articles.get(bike.id)), name: 'City bike' });
await articles.delete(bike.id);
for await (const article of articles.search('Bike*').scope('anyTranslation')) console.log(article.name);
```

## Decisions

- **Plain inputs**: `SalesArticleInput` is an object instead of PHP's immutable builder, with the same checks (a
  name, one price, GUIDs, culture codes such as `nl-NL`). PHP's `withIdentity(id, version)` is the optional `id` and
  `version`.
- **`update(id, changes)` reads first**, as the other resources do, and saves with the version it read; a gross price
  in the changes replaces the net price. For the optimistic lock over a longer time, `save()` an input from
  `salesArticleInput(article)`: it sends the version of that read, as PHP's `update($article->edit())` does.
- **Prices are strings with four decimals** (`'825.0000'`), as PHP's `UnitPrice`; the internal `toUnitPrice()` waits
  for the rates.
- **`import()` returns the rows as plain objects**, as Twinfield sends them.

# API design: phase 22 (currencies)

## API

```ts
const currencies = twinfield.company('1000').currencies;

const usd = await currencies.get('USD');
const rate = currencyRateOn(usd, '2026-03-15')?.rate;
await currencies.create({ code: 'GBP', name: 'Pound sterling', rates: [{ startDate: '2026-01-01', rate: '0.865' }] });
await currencies.update('USD', { rates: [{ startDate: '2026-10-01', rate: '1.1' }], removeRates: ['2026-07-01'] });
await currencies.save({ ...currencyInput(usd), name: 'Dollar' });
await currencies.delete('GBP');
```

## Decisions

- **The Finder check stays**: Twinfield has no `<read>` for currencies and creates a currency for an unknown code,
  so `get()`, `update()` and `delete()` check that the code exists first, and `create()` that it does not, as in PHP.
- **Plain inputs**: `CurrencyInput` is an object instead of PHP's immutable builder. A rate with `status: 'deleted'`
  replaces PHP's `removeRate()`; a later rate with the same start date replaces an earlier one, as PHP's `rate()`
  does.
- **`update(code, changes)` reads once and merges**, as the other resources do: `rates` adds or replaces by start
  date, `removeRates` deletes and sends the current value of the rate, as PHP's `edit()->removeRate()` does.
- **Rates are normalised strings** (`'1.085'`), as PHP's `ExchangeRate`; dates are `yyyy-mm-dd`.
- **Two rates on one start date in a response** throw `UnexpectedResponseError`; PHP's constructor threw
  `InvalidArgumentException`.

# API design: phase 23 (rates)

## API

```ts
const rates = twinfield.company('1000').rates;

const consult = await rates.get('CONSULT');
const price = ratePriceOn(consult, '2026-03-15')?.external;
await rates.create({
	code: 'KM',
	name: 'Kilometres',
	type: 'quantity',
	prices: [{ from: '2026-01-01', internal: '0.15', external: '0.23' }],
});
await rates.update('CONSULT', { newPrice: { from: '2026-07-01', internal: '60', external: '105' } });
await rates.save(newRatePriceFrom(rateInput(consult), { from: '2026-07-01', internal: '60', external: '105' }));
await rates.delete('KM'); // 'deleted' or 'hidden'
for await (const summary of rates.search().rateType('time')) console.log(summary.code);
```

## Decisions

- **Plain inputs**: `RateInput` is an object instead of PHP's immutable builder. A price has an optional line `id`
  (PHP's `existingPrice()`) and `status: 'deleted'` (PHP's `removePrice()`); a later price with the same start date
  replaces an earlier one and keeps its ID, as PHP's `price()` does. The checks run when the input is sent:
  lengths, a unit of 1 or more, at least one price, no overlapping prices, no price that ends before it starts.
- **`update(code, changes)` reads once and merges**, as the other resources do: `prices` adds or replaces by start
  date, `newPrice` ends the open price the day before (PHP's `newPriceFrom()`, also as `newRatePriceFrom()`), and
  `removePrices` deletes a saved price or leaves out a new one.
- **`delete()` and `activate()` do not read first**, as in PHP: a `<projectrate>` with a status for an unknown code
  gives the not-found error instead of creating a rate.
- **`hide` is `hidden`**, as for articles; `delete()` returns `'deleted'` or `'hidden'`.
- **`rateType()` is on `CodeNameSearch`**, the last Finder helper that waited for an enum of a later resource.

# API design: phase 24 (users)

## API

```ts
const users = twinfield.company('1000').users;

const all = await users.list();
const me = await users.current();
await users.create({ code: 'JSMITH', name: 'Jane Smith', role: 'LVL1', culture: 'nl-NL', invite: true });
await users.update('JDOE', { weekHours: 32, grantAccessTo: ['1002'] });
await users.save({ ...userInput(await users.get('JDOE')), disabled: null });
await users.delete('JDOE', { reason: 'noLongerOperative', comment: 'Left the company' });
```

## Decisions

- **Plain inputs that send only what is set**: `UserInput` is an object instead of PHP's immutable builder; a field
  left out is not sent and `null` sends an empty element, as in PHP. The checks run when the input is sent, with the
  same rules (lengths, email addresses, quotas, week hours, `invite` needs `culture` and `role`, `demo` only for
  `accountantCustomer`, no password expiry with single sign-on). `invite()`, `disable()` and `enable()` are
  `invite: true`, `disabled: { from, until }` and `disabled: null`.
- **`update(code, changes)` reads once and merges**, as the other resources do: it sends `userInput(user)` with the
  changes. `grantAccessTo` and `revokeAccessTo` change the company list, and refuse a user with access to all
  companies, as PHP does.
- **Readable string unions**: wire values such as `accountantcustomer`, `NotInvited`, `0`/`1`/`2` for single sign-on
  and `useonlyforcompanycreation` become `accountantCustomer`, `notInvited`, `disabled`/`enabled`/`required` and
  `companyCreationOnly`, as `PaymentMethod` did.
- **`delete(code, { reason, comment, signal })`** takes an options object instead of PHP's positional arguments.
- **A company is still needed**: Twinfield refuses user requests without one (error 359), so the resource throws
  `CompanyError` first, as PHP's `LogicException`.
- **`XmlReader.nullableDateTimeAttribute()`** is new, for `account/@lastlogon`.

# API design: phase 25 (time entries)

## API

```ts
const timeEntries = twinfield.company('1000').timeEntries;

const entry = await timeEntries.save({
	type: 'direct',
	user: 'JDOE',
	date: '2026-11-10',
	project: 'P0099',
	activity: 'A010',
	lines: [{ type: 'time', duration: 240, description: 'Deploy' }],
});
const result = await timeEntries.saveMany([monday, tuesday]);
```

## Decisions

- **Plain inputs with a `type`**: PHP's immutable builder (`TimeEntryInput::direct(...)->time(240)`) becomes an
  object with `type` and `lines`; each line has `type: 'time'` or `type: 'quantity'`. PHP's `direct()` signature
  requires a project and an activity, so `direct` without them is refused at runtime. The checks are PHP's: codes,
  a whole duration from 1, a quantity as a string of 0 or more with a dot, and at least one line. All inputs are
  checked before anything is sent.
- **`saveMany` follows the transactions**: the result has the shape of `SaveManyResult` (`saved` as discriminant,
  `message` as a property), and an empty list gives an empty result without a request, where PHP throws.
- **Readable types**: `DIRECT`, `INDIRECT` and `PERSONAL` are `direct`, `indirect` and `personal`.
- **`containsNode()`** moved from the transaction client to `xml-node.ts`, so both find the messages of their own
  element.
- **Save only**: Twinfield has no read or delete for time entries on the XML web services, so neither has the SDK.

# API design: phase 26 (reporting structures)

## API

```ts
const hierarchies = twinfield.company('1000').hierarchies;

const page = await hierarchies.search('RGS*').get();
const nodes = await hierarchies.searchNodes('RGS').toArray();
const rgs = await hierarchies.get('RGS');
console.log(hierarchyTree(rgs).join('\n'));
const node = findHierarchyNode(rgs, 'A1');
if (node) await hierarchies.bind(node, [{ type: 'BAS', code: '1100' }]);
await hierarchies.save(addHierarchyNode({ code: 'MGMT', name: 'Management report' }, { code: 'R', name: 'Revenue' }));
await hierarchies.update('MGMT', (input) => changeHierarchyNode(input, 'R', (node) => ({ ...node, name: 'Sales' })));
await hierarchies.hide('MGMT');
await hierarchies.delete('MGMT');
```

## Decisions

- **Plain inputs with tree functions**: PHP's immutable builders (`HierarchyInput::create()->addNode()`) become
  plain objects and pure functions: `addHierarchyNode()`, `changeHierarchyNode()` and `removeHierarchyNode()` return
  a new input. A missing root node is one with the code and name of the structure, as in PHP's `create()`.
  `hierarchyInput()` is PHP's `edit()`: it keeps node IDs and `touched` values.
- **`update(code, change)` takes a function**: the changes to a tree are structural, so instead of a changes object
  `update()` reads the structure, passes `hierarchyInput()` to `change`, and saves the result. `find()` is new, as
  for the other resources.
- **Functions instead of iterators**: PHP's recursive iterators become `allHierarchyNodes()`,
  `allHierarchyAccounts()` and `hierarchyTree()`, which draws the lines of PHP's `RecursiveTreeIterator`.
- **Readable unions for data, WSDL values for messages**: balance and access types become `balance`/`debit`/`credit`
  and `none`/`use`/`bind`/`edit`. Message types and codes keep the WSDL values (`Error`, `Touched`,
  `BindingNotUnique`), as `DeclarationMessage` does: they are what Twinfield documents.
- **Arrays instead of variadics**: `bind(node, accounts, signal)` and `unbind()` take an array, so the signal can
  follow. The account type is the existing `GeneralLedgerAccountType` (`BAS`, `PNL`).
- **A company is required**: Twinfield needs one in the SOAP header, so `search()` and `searchNodes()` throw
  `CompanyError` at once and the other methods reject with it before sending.

# API design: phase 27 (bank feeds)

## API

```ts
const page = await twinfield.company('1000').bankFeeds.psd2().inAllCompanies().expiresBetween(null, new Date()).get();
```

## Decisions

- **A `RestSearch` like the others**: `psd2()` gives a `Psd2FeedSearch` with `pattern()`, `inAllCompanies()`,
  `expiresBetween()` and `orderBy()`, and the paging of `RestSearch` (`get()`, `all()`, `toArray()`).
- **Moments as `Date` or ISO string**: `expiresBetween()` takes what `matching.auditTrail()` takes, a `Date` or
  `yyyy-mm-ddThh:mm:ss` with `Z` or an offset, and refuses a moment without a time zone. A `Date` is sent in UTC; a
  string as given. The read moments are ISO strings in UTC, as `JsonReader.timestamp()` gives them.

# API design: phase 28 (ledger accounts)

## API

```ts
const ledgerAccounts = twinfield.company('1000').ledgerAccounts;

const page = await ledgerAccounts.search('80*').types('balance', 'profitAndLoss').modifiedSince(new Date()).get();
const account = await ledgerAccounts.get('71106920-53fc-46d6-9e7f-f6d388454455');
const maybe = await ledgerAccounts.find('71106920-53fc-46d6-9e7f-f6d388454455');
```

## Decisions

- **One `SubAnalysis`**: the REST values `mandatory`, `forbidden` and `allowed` become the `SubAnalysis` of the
  general ledger accounts of the XML web services (`required`, `notAllowed`, `optional`), so the same setting has
  the same values in both APIs. PHP has a separate `Subanalysis` enum.
- **`find()`** is new, as for the sales articles: `undefined` on a `NotFoundError`.
- **`toMoment()` is shared**: the moment check of the bank feeds moved to `dates.ts`, and `modifiedSince()` uses it.

# API design: phase 29 (rate-limit retries)

## API

```ts
const twinfield = new Twinfield({ tokens, fetch: rateLimitRetryFetch() });
const patient = new Twinfield({ tokens, fetch: rateLimitRetryFetch(myFetch, { maxAttempts: 8, maxWaitSeconds: 600 }) });
```

## Decisions

- **A `fetch` wrapper**: PHP wraps a PSR-18 client; the SDK takes a `fetch` option, so the port is a function that
  takes a `fetch` and returns one. It composes with other wrappers, e.g. for logging, and works for `OAuthClient`
  too.
- **The same backoff and limits**: `Retry-After` (1 second without it) doubled on every next attempt, at most 5
  attempts and 120 seconds of waiting by default; a wait that no longer fits is not started, and the last 429 is
  returned so the SDK throws `RateLimitExceededError`.
- **Abortable waits**: `sleep(seconds, signal)` is async; the default timer rejects with the reason of the signal of
  the request, so aborting stops the wait as well as the request.
- **Bodies**: a `Request` object is cloned for every attempt; a `ReadableStream` body is sent once, as PHP does with
  a body that cannot be rewound. The SDK itself sends strings and `FormData`, which can be sent again.

# API design: phase 30 (OAuth extras)

## API

```ts
const { url, state, nonce, codeVerifier } = await oauth.createAuthorizationUrl();
const tokens = await oauth.exchangeCode(code, { codeVerifier, nonce });
const { subject, userCode, organisationId, claims } = await oauth.userInfo(tokens.accessToken);
const idClaims = idTokenClaims(tokens.idToken ?? '');
```

## Decisions

- **`userInfo()` on `OAuthClient`**: PHP's `TwinfieldResourceOwner` comes from league/oauth2-client's
  `getResourceOwner()`; the SDK has no such base, so it is a method next to `validateAccessToken()`, with the same
  names (`userCode`) and the same error for a missing claim. The endpoint is a new `OAuthEndpoints.userInfo`, always
  Twinfield's own, as for the access token validation.
- **An opt-in nonce check**: `createAuthorizationUrl()` already sent a random nonce; `exchangeCode()` now checks the
  `nonce` claim of the ID token when you pass the nonce, and throws `OAuthError` (`invalid_id_token`) otherwise. It
  is opt-in, so existing logins keep working.
- **No signature check**: the ID token comes straight from the token endpoint over TLS, which OpenID Connect Core
  3.1.3.7 allows instead of checking the signature. Checking it would need the JWKS of Twinfield and of
  twinfield-connect, and crypto that differs per runtime. `idTokenClaims()` says so in its documentation.
