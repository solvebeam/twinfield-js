---
title: Log in (OAuth 2.0)
description: Log in to Twinfield from JavaScript with OpenID Connect, exchange the code for tokens and request the right scopes.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield OAuth 2.0 login in JavaScript'
---

Twinfield uses OpenID Connect at Wolters Kluwer Identity. You can log in in two ways:

- **With your own Twinfield client**: `new OAuthClient(…)`. You need a client ID and secret from Twinfield.
- **Through [Twinfield Connect](/guides/twinfield-connect/)**: `OAuthClient.connect(…)`. This is the OAuth proxy of
  SolveBeam for apps without their own Twinfield client.

Both work the same from here on.

## Usage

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
Twinfield itself, also through Twinfield Connect.

Then give the refresh token to a `RefreshTokenProvider` and create the client: see
[Access tokens](/guides/access-tokens/). The [Cloudflare Worker example](/examples/cloudflare-worker/) has the whole
flow, with the checks around these steps.

An `OAuthError` with `error === 'invalid_grant'` on a refresh means the refresh token expired or was revoked: send the
user to the login again.

## Scopes

`createAuthorizationUrl()` asks for the identity scopes by default, `IDENTITY_SCOPES`:
`openid twf.user twf.organisation twf.organisationUser offline_access`. They identify the user and keep the session;
every API needs them:

| Scope | `Scope` | Description |
|---|---|---|
| `openid` | `Scope.OpenId` | Standard OpenID Connect scope. Required for the other identity scopes. |
| `twf.user` | `Scope.User` | Twinfield ID and user code of the user. |
| `twf.organisation` | `Scope.Organisation` | Organisation code, ID and cluster URL (`twf.clusterUrl`). |
| `twf.organisationUser` | `Scope.OrganisationUser` | The organisation user. **Mandatory** to log in. |
| `offline_access` | `Scope.OfflineAccess` | Needed for a refresh token. |

The SDK needs `twf.organisationUser` and `twf.organisation`: `validateAccessToken()` throws when one of their claims
is missing. The validation gives the cluster URL, the organisation, the user code and the scopes of the token;
`twinfield.organisation()` and `twinfield.userCode()` return them, and `users.current()` reads the user. See
[Offices and companies](/guides/companies/).

### REST API scopes

Every operation of the [REST API](/guides/rest-api/) needs one of the `read…`/`write…` scopes on top of the identity
scopes; without it Twinfield answers HTTP 403 and the SDK throws an `AccessDeniedError`. Your OAuth client must be
allowed to request them. A list of scopes you pass replaces the default, so include `IDENTITY_SCOPES`:

```ts
import { IDENTITY_SCOPES, Scope } from '@solvebeam/twinfield';

const { url } = await oauth.createAuthorizationUrl({
	scopes: [...IDENTITY_SCOPES, Scope.ReadBudgets, Scope.ReadBudgetScenarios],
});
```

| Scope | `Scope` | SDK |
|---|---|---|
| `readArticles` | `Scope.ReadArticles` | [`salesArticles`](/guides/sales-articles/): search, read, cultures, export |
| `writeArticles` | `Scope.WriteArticles` | `salesArticles`: create, update, delete, import |
| `readBankAccounts` | `Scope.ReadBankAccounts` | [`bankFeeds.psd2()`](/guides/bank-feeds/) |
| `readBookkeeping` | `Scope.ReadBookkeeping` | [`ledgerAccounts`](/guides/ledger-accounts/) |
| `readBookkeepingMatches` | `Scope.ReadBookkeepingMatches` | [`matching`](/guides/matching/): the audit trail |
| `readBudgets` | `Scope.ReadBudgets` | [`budgets`](/guides/budgets/): lines |
| `writeBudgets` | `Scope.WriteBudgets` | `budgets`: change, copy, spread and import lines |
| `readBudgetScenarios` | `Scope.ReadBudgetScenarios` | `budgets` and `spreadingTemplates` on the REST API |
| `writeBudgetScenarios` | `Scope.WriteBudgetScenarios` | `budgets.create()` and other changes, `spreadingTemplates` |
| `readCustomers` | `Scope.ReadCustomers` | [`customers.changes()`](/guides/customers-and-suppliers/), [`postingRules`](/guides/posting-rules/) |
| `readSuppliers` | `Scope.ReadSuppliers` | `suppliers.changes()`, `postingRules` |
| `readFixedAssets` | `Scope.ReadFixedAssets` | [`fixedAssets`](/guides/fixed-assets/) |
| `readVat` | `Scope.ReadVat` | [`vatCodes.searchDetails()`](/guides/vat-codes/) |
| `readVatGroup` | `Scope.ReadVatGroup` | VAT groups; also gives access to the ledger accounts |

For more details, see the [Twinfield OpenID Connect documentation](https://developers.twinfield.com/documentation/api/authentication/openid-connect-auth).
