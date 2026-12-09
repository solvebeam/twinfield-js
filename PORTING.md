# Porting twinfield-php to JavaScript

This SDK is a port of [solvebeam/twinfield-php](https://github.com/solvebeam/twinfield-php) and
[solvebeam/twinfield-oauth2-php](https://github.com/solvebeam/twinfield-oauth2-php). It keeps the wire format,
the names and the checks, but uses idiomatic JS:

- Everything is async.
- Data are plain objects with interfaces (`OfficeSummary`, `Organisation`); behaviour lives in classes.
- Errors are `…Error` classes, not `…Exception`.
- PSR-18/PSR-17/PSR-6 become an injectable `fetch` and an async `TokenCache`.
- SOAP attributes and reflection (`#[SoapName]`) become small builder functions (`element()`).

## Class map

| PHP                                                                            | JS                                                                                                | Notes                                                                                        |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `OAuth2\Provider\Twinfield` (league/oauth2-client)                             | `OAuthClient`                                                                                     | `createAuthorizationUrl`, `exchangeCode`, `refresh`, `validateAccessToken`                   |
| twinfield-connect-php provider                                                 | `OAuthClient.connect()`                                                                           | Same client, Connect endpoints, PKCE S256                                                    |
| twinfield-connect-php `Registration`, `ConnectClient`                          | `registerConnectClient()`, `ConnectClient` (interface)                                            | Errors are `OAuthError`                                                                      |
| twinfield-cli `twf login`, `status`, `token`, `logout`, `office list`          | `npx twf …` (`@solvebeam/twinfield/node`)                                                         | Same `credentials.json` format, so PHP and JS share logins                                   |
| twinfield-cli `Credentials::default()`                                         | `defaultCredentials()`                                                                            | Async; options object with `profile`, `store`, `env`, `fetch`                                |
| twinfield-cli `CredentialStore`, `Profile`, `ProfileAccessTokenProvider`       | `CredentialStore`, `Profile` (interface), `ProfileTokenProvider`                                  | A lock file instead of `flock()`; see below                                                  |
| twinfield-cli `LoopbackLogin`, `CredentialsException`                          | `loopbackLogin()`, `CredentialsError`                                                             |                                                                                              |
| `OAuth2\AccessTokenValidation`                                                 | `AccessTokenValidation` (interface)                                                               | `exp` → `expiresAt` in ms; `organisation: { id, code }`                                      |
| `OAuth2\Scope`                                                                 | `Scope`, `IDENTITY_SCOPES`                                                                        |                                                                                              |
| `IdentityProviderException`                                                    | `OAuthError`                                                                                      | `error`, `errorDescription`, `status`                                                        |
| league `AccessToken`                                                           | `TokenSet`                                                                                        | `refresh()` keeps the old refresh token when none is returned                                |
| `Authentication\AccessTokenProvider`                                           | `AccessTokenProvider`                                                                             | One async `getSession()` instead of four getters                                             |
| `Authentication\StaticAccessTokenProvider`                                     | `StaticAccessTokenProvider`                                                                       |                                                                                              |
| `Authentication\RefreshTokenAccessTokenProvider`                               | `RefreshTokenProvider`                                                                            | `TokenCache` instead of PSR-6, `onRefreshToken` callback, de-duplicates concurrent refreshes |
| `Authentication\AuthenticationHeader`                                          | `SoapHeader` (internal)                                                                           |                                                                                              |
| `Twinfield`                                                                    | `Twinfield`                                                                                       | `offices`, `finder()`, `call()`, `lastRateLimit`, `session()`                                |
| `Soap\SoapEnvelope`, `SoapEnvelopeBuilder`, `SoapName`, `SoapArray`            | `buildEnvelope()` (internal), `element()`, `arrayOfString()` (internal)                           |                                                                                              |
| `Soap\SoapClient`, `SoapResponse`, `SoapResponseMapper`                        | `SoapClient` (internal), `SoapPayload`, `parseXml()` + `child()`/`children()`/`text()` (internal) |                                                                                              |
| `Soap\SoapFaultException`                                                      | `SoapFaultError`                                                                                  |                                                                                              |
| `Soap\ClassicServiceFaultException`                                            | `ClassicServiceFaultError`                                                                        |                                                                                              |
| `Soap\CommandQueryFaultException`                                              | `CommandQueryFaultError`                                                                          |                                                                                              |
| `Soap\AccessDeniedException`                                                   | `AccessDeniedError`                                                                               |                                                                                              |
| `Soap\RateLimitExceededException`                                              | `RateLimitExceededError`                                                                          | `rateLimit` object instead of five `rateLimit*` properties                                   |
| `Soap\RateLimit`, `LastRateLimit`                                              | `RateLimit`, `twinfield.lastRateLimit`                                                            |                                                                                              |
| `Soap\ErrorCode`                                                               | `ErrorCode`                                                                                       | `as const` object                                                                            |
| `Finder\FinderQuery`, `FinderResult`, `Search`, `SearchResponse`, `FinderData` | `FinderQuery`, `FinderResult`                                                                     | `all()` is an async generator                                                                |
| `Finder\FinderType`                                                            | `FinderType`                                                                                      |                                                                                              |
| `Finder\FinderException`, `FinderMessage`, `FinderMessageType`                 | `FinderError`, `FinderMessage`, `FinderMessageType`                                               | `FinderErrorCode` is a plain string                                                          |
| `Finder\CodeNameSearch`, `CodeNameSearchResult`                                | `CodeNameSearch`, `CodeNameSearchResult`                                                          | Async iterable, `toArray()`; only `forOrganisation`                                          |
| `Office\OfficeResource`                                                        | `OfficeResource`                                                                                  | `list()` and `search()` only                                                                 |
| `Office\OfficeSummary`                                                         | `OfficeSummary`, `officeSummaryFromFinderRow()`                                                   |                                                                                              |
| `Organisation\Organisation`, `CompanyReference`                                | `Organisation`, `CompanyReference` (interfaces)                                                   |                                                                                              |
| `UnexpectedResponseException`                                                  | `UnexpectedResponseError`                                                                         |                                                                                              |

## Node.js helpers

`@solvebeam/twinfield/node` is the only part that uses Node.js APIs; the main entry point stays web standards only.

Node.js has no `flock()`, so `CredentialStore` locks with a `credentials.json.lock` file next to it. That protects
Node.js processes from each other, but not from a PHP process that refreshes the same profile at the same moment.
twinfield-connect hands out a new refresh token on every refresh, but the old one keeps working, so the worst case
is one lost write of an access token.

The not-yet-ported commands of the PHP CLI are `process-xml` and `deleted-transaction list`.

## Still to port

Roughly in order of usefulness:

- [ ] **Company context**: `Twinfield::company()`, `withoutCompany()`, `companyCode()`, `companyId()` (code → GUID
      through the office list) and `CompanyIds`. The `CompanyCode` header is already supported in `buildEnvelope()`.
- [ ] **ProcessXml**: `processXml()`, `ProcessXmlString`, `ProcessXmlResult`, `ProcessXmlException`.
- [ ] **Offices**: `get()`, `find()`, `current()`, the full `Office` with its sub-objects (`OfficeGeneral`,
      `VatManagement`, …) and `OfficeNotFoundException`.
- [ ] **Finder**: `CodeNameSearch.forCompany` and searching in all companies, plus the remaining helpers
      (`company`, `inAllCompanies`, `modifiedSince`, `group`, `includeHidden`, `dimensionType`, `financialLevel`,
      `ofDimension`, `withoutTaxGroup`, `withoutAccessRules`, `withMutualCompanies`, `rateType`, `vatType`,
      `articleVat`) and `FinderErrorCode`.
- [ ] **Rate limits**: `Http\RateLimitRetryClient` as a `fetch` wrapper.
- [ ] **OAuth extras**: userinfo (`TwinfieldResourceOwner`), and an ID-token nonce check.
- [ ] **REST client** (`Rest\RestClient`, `{cluster}/Api/…`).
- [ ] **Resources**: transactions, deleted transactions, transaction blocked values, dimensions (customers,
      suppliers, general ledger, cost centres, fixed assets, projects, …), browse data, budgets, bank books, cash
      books, electronic bank statements, periods, pay and collect, matching, VAT, articles, and so on.
