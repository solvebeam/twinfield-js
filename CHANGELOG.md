# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-22

### Added

- The option `onWarnings` of `new Twinfield()` and `twinfield.withWarningHandler()`: the warnings of ProcessXml requests that Twinfield processed, e.g. that the date of a saved transaction is in another period. The resources return what was saved, without the warnings.

## [0.2.0] - 2026-12-10

### Added

- `twinfield.postingRules.modifiedSince()`: the REST posting rules, ported from twinfield-php.
- `budgets.get()` and `budgets.find()`, and `fixedAssets.find()`: `undefined` instead of a `NotFoundError`, like the other resources.
- `FinderResult.messages`: the `Warning` and `Informational` messages of a Finder search, which were dropped. Errors still throw a `FinderError`.
- The option `timeout` of `new Twinfield()`, opt-in, and a timeout of 30 seconds on the requests of `OAuthClient` (option `timeout`).
- The option `isTrustedClusterUrl` of `new Twinfield()`, e.g. to allow a proxy, see Changed.
- The option `random` of `rateLimitRetryFetch()`, to make its wait predictable in tests.
- `AccessTokenProvider.invalidate()`, implemented by `RefreshTokenProvider` and `ProfileTokenProvider`.

### Changed

- When Twinfield refuses an access token before it expires (HTTP 401 or fault 354 `TokenInvalid`, e.g. a revoked token), the client gets a new access token and sends the request once more. A refused token means Twinfield did nothing, so this is safe for changes too.
- The client only sends the access token to a cluster URL with `https` on `twinfield.com` or a subdomain of it, and throws an `UntrustedClusterUrlError` for another one, e.g. from a tampered token cache. Pass `isTrustedClusterUrl` to allow a proxy.
- Requests refuse text with a character that XML does not allow, such as U+0001 from a copied text, with a `TypeError` that names the element or attribute. Twinfield refused the whole (bulk) request.
- `rateLimitRetryFetch()` adds up to 10% jitter to its wait, so clients that hit the rate limit at the same time do not retry at the same time.
- Invalid whole numbers throw a `RangeError` that names the value, e.g. `Limit must be a whole number of 1 or more, 0 given.` Some checks threw a `TypeError`, e.g. for the budget year, the ID of an address or bank account, discount and due days, the number of periods of a fixed asset, and the offset and limit of a REST search.
- The resources of a client are made on first use: `company()` made 44 of them, and a SOAP and REST client, for every new client.
- The type definitions no longer need the `DOM` library of TypeScript; the web APIs the SDK uses are in `WebWorker` too.

### Deprecated

- `budgets.getById()`: use `budgets.get()`.

### Fixed

- `-0` amounts are read and sent as `0.00` instead of `-0.00`, which failed the check that an amount must not be negative.
- Time entries with a negative quantity are read instead of refused.
- When one caller of the shared company GUID lookup aborts, the lookup keeps running for the other callers.
- JSON numbers with a float error, such as `0.30000000000000004`, are rounded to 15 significant digits, like twinfield-php, instead of failing as an amount.
- `modifiedSince` and other moments refuse an invalid `Date` before sending; budget searches take a `Date` too.
- A GUID in a `Location` header, a file name in `Content-Disposition` (`filename*` first, `.` and `..` refused), an `expires_in` of 0 or less, and an invoice number below 1 are checked.
- XML with an HTML entity such as `&nbsp;`, or a character reference XML does not allow such as `&#1;`, throws an `UnexpectedResponseError`.
- An HTTP error with a SOAP body but without SOAP fault throws instead of counting as success.
- `Retry-After` given as an HTTP date, such as `Wed, 10 Dec 2026 12:00:00 GMT`, is read as the seconds until then.

## [0.1.0] - 2026-12-10

First release: a port of [twinfield-php](https://github.com/solvebeam/twinfield-php) on web standards, for Node.js, Deno, Bun and Cloudflare Workers.

[unreleased]: https://github.com/solvebeam/twinfield-js/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/solvebeam/twinfield-js/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/solvebeam/twinfield-js/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/solvebeam/twinfield-js/releases/tag/v0.1.0
