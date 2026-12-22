---
title: "Posting rules"
description: Read the posting rules of Twinfield customers and suppliers on the REST API in JavaScript, changed since a moment you choose.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield posting rules in JavaScript'
---

Posting rules of customers and suppliers on the REST API, read-only.

```ts
const rules = twinfield.company('1000').postingRules.modifiedSince('2000-01-01T00:00:00Z');

for await (const rule of rules) console.log(rule.type, rule.accountId, rule.amount, rule.lines.length);
```

The posting rules of the customers and suppliers on the REST API are read-only (scope `readCustomers` or
`readSuppliers`). Twinfield requires a moment; use one long ago for all rules. The references are GUIDs: turn them
into codes with [`ledgerAccounts`](/guides/ledger-accounts/). The posting rules of one customer or supplier are also on `customers.get()`, see [Customers and suppliers](/guides/customers-and-suppliers/).
