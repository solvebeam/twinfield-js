---
title: "REST API"
description: Send a request to any endpoint of the Twinfield REST API from JavaScript, with the right scope and the GUIDs filled in.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield REST API in JavaScript and TypeScript'
---

For REST endpoints without a resource, `rest()` sends a request. `{organisationId}` and `{companyId}` become the
GUIDs of the client; decimals in a body go as `jsonNumber('…')`, so no float is sent:

```ts
const company = twinfield.company('1000');
const response = await company.rest('GET', '/organisations/{organisationId}/companies/{companyId}/budgeting/budgets', {
	query: { searchPattern: '20*' },
});
for (const item of response.json().list('items')) console.log(item.string('code'));
```

Every REST operation needs a REST scope on top of the identity scopes, e.g. `readBudgets`; without it Twinfield answers HTTP 403 and the SDK throws an `AccessDeniedError`. See [Scopes](/guides/oauth2/#scopes). Errors of the REST API are `RestError`s, see [Errors](/guides/errors/).

These resources use the REST API: [budgets](/guides/budgets/) (lines), [fixed assets](/guides/fixed-assets/), [sales articles](/guides/sales-articles/), [ledger accounts](/guides/ledger-accounts/), [posting rules](/guides/posting-rules/), [bank feeds](/guides/bank-feeds/), the changes of [customers and suppliers](/guides/customers-and-suppliers/), the details of [VAT codes](/guides/vat-codes/) and the audit trail of [matching](/guides/matching/).
