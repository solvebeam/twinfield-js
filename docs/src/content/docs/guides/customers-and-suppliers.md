---
title: "Customers and suppliers"
description: Search, read, create and update Twinfield customers and suppliers in JavaScript, with their addresses and bank accounts.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield customers and suppliers in JavaScript'
---

[Customers](https://developers.twinfield.com/documentation/api/master-data/customers/) and [suppliers](https://developers.twinfield.com/documentation/api/master-data/suppliers/) are dimensions of type `DEB` and `CRD`, with financial settings, addresses, bank accounts and posting rules.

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
