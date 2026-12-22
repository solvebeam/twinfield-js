---
title: "Sales invoices"
description: Create, calculate, update and finalize Twinfield sales invoices of the classic invoicing module in JavaScript.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield sales invoices in JavaScript'
---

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
