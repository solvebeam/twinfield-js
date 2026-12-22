---
title: Errors
description: "The errors the Twinfield JavaScript SDK throws and when: login, missing scopes, rate limits, SOAP faults and records not found."
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield API errors in JavaScript'
---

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

Check the class with `instanceof`, e.g. to send the user to the login again:

```ts
import { OAuthError, RateLimitExceededError, TwinfieldError } from '@solvebeam/twinfield';

try {
	await twinfield.company('1000').customers.get('1000');
} catch (error) {
	if (error instanceof OAuthError && error.error === 'invalid_grant') {
		// The refresh token expired or was revoked: log in again.
	} else if (error instanceof RateLimitExceededError) {
		// See Rate limits.
	} else if (error instanceof TwinfieldError) {
		console.error(error.name, error.message);
	} else {
		throw error;
	}
}
```

Errors that wrap another error keep it in `cause`. Wrong input, such as an empty code or a period number out of range,
throws a `TypeError` or `RangeError` before anything is sent. See [Rate limits](/guides/rate-limits/) for
`RateLimitExceededError`.
