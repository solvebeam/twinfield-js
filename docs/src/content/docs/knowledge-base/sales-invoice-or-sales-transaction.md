---
title: Sales invoice or sales transaction?
description: When to create a sales transaction and when a sales invoice through the Twinfield web services, and how to do both in JavaScript.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield sales invoice or transaction in JavaScript'
---

When your software sends sales to Twinfield, there are two options: book a **sales transaction** for an invoice you made yourself, or let Twinfield make the **sales invoice**. This article from the Twinfield community explains the difference.

## The article

**Source:** [Hoe maak ik via webservices een verkoopfactuur of een verkoopboeking aan?](https://wktaaeu.my.site.com/nlcommunity/s/article/Hoe-maak-ik-via-webservices-een-verkoopfactuur-of-een-verkoopboeking-aan?language=nl_NL), Twinfield community (Wolters Kluwer). Created 1 December 2021, updated 3 November 2026, quoted on 9 November 2026.

> **Hoe maak ik via webservices een verkoopfactuur of een verkoopboeking aan?**
>
> In dit artikel wordt uitgelegd wat de opties voor verkooptransacties zijn.
>
> Indien in het aanleverende pakket al een verkoopfactuur wordt aangemaakt, dan volstaat het om in Twinfield een verkoopboeking aan te maken.
>
> Bij verkoopboekingen worden enkel de onderliggende transacties ingelezen. Er zal geen factuur in Twinfield worden gemaakt. De verkoopboeking wordt na het importeren gelijk vastgelegd in het grootboek.
>
> Bij verkoopfacturen kan in Twinfield een factuur worden gemaakt en verstuurd. Nadat de factuur is gejournaliseerd wordt de boeking vastgelegd in het grootboek.
>
> Het is op dit moment niet mogelijk om een koppeling maken tussen de verkoopmodule, de blauwe tegels, en een externe partij. Alle facturen moeten daadwerkelijk ook in Twinfield worden aangemaakt.
>
> In de Classic facturatiemodule is het wel mogelijk om een koppeling te realiseren via de API.
>
> Op basis van een verkooptransactie, dus na het journaliseren van de verkoopfactuur, is het mogelijk om:
>
> - Ontvangsten via het bankafschrift af te letteren tegen de verkoopboeking
> - Een rapport op te vragen met openstaande posten
> - Het rapport debiteurenkaart op te vragen
> - De balans en winst- & verliesrekening bij te werken
> - Aan te manen
>
> Handige links:
>
> - Verkoopboekingen: <https://accounting.twinfield.com/webservices/documentation/#/ApiReference/Transactions/SalesTransactions>
> - Verkoopfacturen: <https://accounting.twinfield.com/webservices/documentation/#/ApiReference/Transactions/SalesInvoices>

## In short

| | Sales transaction (_verkoopboeking_) | Sales invoice (_verkoopfactuur_) |
|---|---|---|
| Who makes the invoice | Your own software | Twinfield, which can also send it |
| What Twinfield gets | The booking: customer, revenue, VAT | Customer, articles, quantities |
| In the general ledger | Right after the import | After the invoice is final (_gejournaliseerd_) |
| Request | `<transaction>` with day book `VRK` | `<salesinvoice>` |
| With this SDK | `company.salesTransactions` | `company.salesInvoices` |
| Module | – | The Classic invoicing module only, not the new sales module (the blue tiles) |

Either way, the result is a sales transaction in the general ledger. You can then match payments against it, report open items, and send reminders.

The links in the article go to the old API reference. The current documentation is on the Twinfield developer portal: [sales transactions](https://developers.twinfield.com/documentation/api/transaction-data/sales-transactions/) and [sales invoices](https://developers.twinfield.com/documentation/api/transaction-data/sales-invoices/).

## With this SDK

### Sales transaction

The invoice is made in your own software: `company.salesTransactions` books it. The SDK calculates the total line for the customer (including VAT) from the revenue lines (without VAT) and their VAT amounts, so the transaction always balances. Give the VAT amount of each line with `vatValue`: the SDK does not look up the percentage of the VAT code. See [Transactions](/guides/transactions/).

```ts
const company = twinfield.company('1000');

const transaction = await company.salesTransactions.create({
	dayBook: 'VRK',
	customer: '1000',
	invoiceNumber: '2026-0042',
	date: '2026-11-09',
	dueDate: '2026-12-09',
	// 100.00 revenue without VAT, and 21.00 VAT with VAT code VH.
	lines: [{ dim1: '8000', value: '100.00', vatCode: 'VH', vatValue: '21.00' }],
});

console.log(transaction.dayBook, transaction.number, transaction.value);
```

New transactions are provisional, so you can still check them in Twinfield. Set `final: true` to put it in the general ledger at once, as the article describes. A credit note is the same transaction with `creditNote: true`.

### Sales invoice

Twinfield makes the invoice: `company.salesInvoices` sends a `<salesinvoice>` with an invoice type, the customer and a line per article. Twinfield gives the invoice number and calculates the amounts and VAT. The invoice is a concept, so it can still be changed. Making it final is the _journaliseren_ of the article: Twinfield then books the sales transaction. See [Sales invoices](/guides/sales-invoices/).

```ts
import type { SalesInvoiceInput } from '@solvebeam/twinfield';

const invoices = twinfield.company('1000').salesInvoices;

const input: SalesInvoiceInput = {
	invoiceType: 'FACTUUR',
	customer: '1000',
	paymentMethod: 'bank',
	// The one-off item 0: your own description and price, without VAT.
	lines: [{ article: '0', description: 'Consultancy November', unitPriceExcl: '100.00', vatCode: 'VH' }],
};

// Check and calculate it first, without saving.
console.log('Total:', (await invoices.calculate(input)).totals.valueInc);

const concept = await invoices.create(input);
const invoice = await invoices.finalize(concept.invoiceType, concept.invoiceNumber);

// The sales transaction in the general ledger.
const transaction = await invoices.salesTransaction(invoice);

console.log('Invoice', invoice.invoiceNumber, 'booked as', transaction.dayBook, transaction.number);
```

Set `status: 'final'` on the input to make the invoice final when you create it. A final invoice can't be changed, and the API can't delete sales invoices. `invoices.invoiceTypes()` lists the invoice types. As the article says, this only works for the Classic invoicing module: there is no web service for the new sales module (the blue tiles).

### After the booking

With the sales transaction in the general ledger, you can match a payment against it. A line of a bank transaction with the customer (`dim2`) and the `invoiceNumber` pays the invoice; `company.matching.match()` links existing transaction lines. See [Transactions](/guides/transactions/) and [Matching](/guides/matching/). Unpaid invoices are in `company.salesTransactions.openInvoices()`, e.g. `openInvoices().customer('1000')`.
