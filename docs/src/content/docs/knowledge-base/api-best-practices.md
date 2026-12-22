---
title: API best practices
description: Twinfield's API Best Practices series, and where to find each topic in the JavaScript SDK, from rate limits to a shadow database.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield API best practices for JavaScript'
---

Twinfield has a series of articles with best practices for building an API integration. This introduction lists all articles in the series: what to know before you start, how to connect, common integrations, importing and retrieving data, and the API limits.

## The article

**Source:** [API Best Practices - Introduction](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Introduction?language=en_US), Twinfield community (Wolters Kluwer). Quoted on 9 November 2026.

> This series guides you through the process of building your API integration with Twinfield. The purpose of these articles is to share best practices, help you understand key concepts, and highlight important considerations and potential pitfalls. We also explore common integration scenarios to provide practical examples and help you get started with popular use cases.
>
> **Things to know before you start**
>
> - [What does the certification process for Twinfield's API look like?](https://wktaaeu.my.site.com/nlcommunity/s/article/Wat-komt-er-aan-bod-tijdens-de-certificering?language=en_US)
> - [Why is the office code an important identifier?](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Why-is-the-office-code-an-important-identifier?language=en_US)
> - [How does matching work in Twinfield?](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-How-does-matching-work-in-Twinfield?language=en_US)
> - [How to determine the period table?](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-How-to-determine-the-period-table?language=en_US)
>
> **Setting up a connection to Twinfield**
>
> - [Setting up a connection using OAuth2](https://wktaaeu.my.site.com/nlcommunity/s/article/Setting-up-OAuth-2-0-Introduction?language=en_US)
> - [Retrieving a list of offices that you can access](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Retrieving-a-list-of-offices-that-you-can-access?language=en_US)
>
> **Common API connections**
>
> - [API Best Practices - POS (Point of Sale) system](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-POS-Point-of-Sale?language=en_US)
> - [Webshop](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Common-API-connections-Webshop?language=en_US)
> - [Medical professionals](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Common-API-connections-Medical-professionals?language=en_US)
>
> **Importing data into Twinfield**
>
> - [Importing sales transactions including customers](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Importing-sales-transactions?language=en_US)
> - [Importing purchase transactions including suppliers](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Importing-purchase-transactions-including-suppliers?language=en_US)
> - [Importing cash transactions](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Importing-cash-transactions?language=en_US)
> - [Importing journal transactions](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Importing-journal-transactions?language=en_US)
>
> **Retrieving data from Twinfield**
>
> - [Keeping a shadow database with customers/suppliers](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Keeping-a-shadow-database-with-customers-and-suppliers?language=en_US)
> - [Keeping a shadow database with transactions from Twinfield](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Keeping-a-shadow-database-with-transactions-from-Twinfield?language=en_US)
> - [Downloading open invoices from Twinfield](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-Downloading-open-invoices-from-Twinfield-summary?language=en_US)
>
> **API Rate Limits**
>
> - [Information about Twinfield API Rate Limits](https://developers.twinfield.com/documentation/getting-started/fair-use-policy#rate-limits)
> - [How to adjust my Twinfield API connection to match the API limit on number of transaction lines?](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-Practices-How-to-adjust-my-Twinfield-API-connection-to-match-the-API-limit-on-number-of-transaction-lines?language=en_US)
> - [How to adjust my API connection to fit Twinfield API limits?](https://wktaaeu.my.site.com/nlcommunity/s/article/API-Best-practices-How-to-adjust-my-API-connection-to-fit-Twinfield-API-limits?language=en_US)
>
> **Getting more help**
>
> - [How do I create an API-related support-case?](https://wktaaeu.my.site.com/nlcommunity/s/article/Hoe-maak-ik-een-case-aan-inzake-API-koppelingen?language=en_US)
> - [Link to the Support Portal (for Twinfield, Basecone, Alure Online)](https://wktaaeu.my.site.com/nlcommunity/s)

The links in the article are relative links on the community site; they are written out in full here.

## With this SDK

Where to find each topic of the series in this SDK:

| Topic | With this SDK |
|---|---|
| The office code as identifier | [Companies](/guides/companies/): `twinfield.company('1000')` gives a client for one company, and every model and browse row knows its company and organisation. Twinfield now calls an office a _company_. |
| Matching | [Matching](/guides/matching/): `company.matching.match()` links transaction lines, and `matching.auditTrailSince()` gives what changed |
| The period table | [Periods](/guides/periods/): `company.periods.years()` and `company.periods.list(2026)` |
| OAuth2 | [OAuth2](/guides/oauth2/) and [Access tokens](/guides/access-tokens/); without your own Twinfield client: [Twinfield Connect](/guides/twinfield-connect/) |
| Offices you can access | [Companies](/guides/companies/): `twinfield.offices.list()` and `twinfield.offices.search()` |
| POS system | [Transactions](/guides/transactions/): a cash transaction per day with `company.cashTransactions.create()`, and [Bank and cash books](/guides/bank-and-cash-books/) |
| Webshop | [Sales invoice or sales transaction?](/knowledge-base/sales-invoice-or-sales-transaction/), [Customers and suppliers](/guides/customers-and-suppliers/) and [Transactions](/guides/transactions/) |
| Sales transactions including customers | `company.salesTransactions` in [Transactions](/guides/transactions/), and `company.customers` in [Customers and suppliers](/guides/customers-and-suppliers/) |
| Purchase transactions including suppliers | `company.purchaseTransactions` in [Transactions](/guides/transactions/), and `company.suppliers` in [Customers and suppliers](/guides/customers-and-suppliers/) |
| Cash transactions | `company.cashTransactions` in [Transactions](/guides/transactions/) |
| Journal transactions | `company.journalTransactions` in [Transactions](/guides/transactions/) |
| Shadow database with customers/suppliers | `customers.search()` and `suppliers.search()` in [Customers and suppliers](/guides/customers-and-suppliers/), page by page or as an async iterator; see also [Finder](/guides/finder/) |
| Shadow database with transactions | [Keeping a shadow database with transactions](/knowledge-base/shadow-database-with-transactions/), [Browse data](/guides/browse-data/) and [Deleted transactions](/guides/deleted-transactions/) |
| Open invoices | `company.salesTransactions.openInvoices()` and `company.purchaseTransactions.openInvoices()` in [Transactions](/guides/transactions/) |
| Rate limits | [Rate limits](/guides/rate-limits/), and see below |
| Many transaction lines | `saveMany()` in [Transactions](/guides/transactions/): several transactions in one request, with a result per transaction, `saved` or `failed` |

### Rate limits

When Twinfield answers HTTP 429 Too Many Requests, the SDK throws a `RateLimitExceededError`. It does not retry by itself: your integration decides when to try again, or you pass `rateLimitRetryFetch()` as `fetch`, which waits and retries for you (see [Retrying automatically](/guides/rate-limits/#retrying-automatically)). `retryAfterSeconds` has the value of the `Retry-After` header, or `undefined` when Twinfield did not send one. `concurrencyLimitExceeded` says whether the concurrency limit was exceeded instead of the rate limit. See [Rate limits](/guides/rate-limits/#with-this-sdk) for the other properties and exponential backoff.

```ts
import { RateLimitExceededError } from '@solvebeam/twinfield';

const customers = twinfield.company('1000').customers;

let customer;

try {
	customer = await customers.get('1000');
} catch (error) {
	if (!(error instanceof RateLimitExceededError)) {
		throw error;
	}

	await new Promise((resolve) => setTimeout(resolve, (error.retryAfterSeconds ?? 60) * 1000));

	customer = await customers.get('1000');
}
```

See also [Errors](/guides/errors/).
