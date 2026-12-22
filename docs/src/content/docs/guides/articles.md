---
title: "Articles"
description: Search, create and update Twinfield articles and sub-articles of the classic invoicing module in JavaScript, with their prices.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield articles in JavaScript: classic invoicing'
---

[Articles](https://developers.twinfield.com/documentation/api/master-data/articles/) (items) of the classic
invoicing module, with their sub-articles: the article has the VAT code and what may be changed on the invoice, the
sub-articles the prices and revenue accounts. They are not the [sales articles](/guides/sales-articles/) of the REST API.

```ts
import { subArticleInput } from '@solvebeam/twinfield';

const articles = twinfield.company('1000').articles;

for await (const summary of articles.search('BIKE*').articleVat('exclusive')) console.log(summary.code);

await articles.create({
	code: 'BIKE',
	name: 'Bike summer edition',
	vatCode: 'VH',
	unitNameSingular: 'Piece',
	unitNamePlural: 'Pieces',
	subArticles: [
		{ code: 'BIKE.L', name: "Lady's bike", generalLedgerAccount: '8050', unitPriceExcl: '750.00' },
		{ code: 'BIKE.M', name: "Man's bike", generalLedgerAccount: '8051', unitPriceExcl: '760.00' },
	],
});

const bike = await articles.get('BIKE');
const [lady] = bike.subArticles;
await articles.update('BIKE', {
	subArticles: [{ ...subArticleInput(lady), unitPriceExcl: '799.00', unitPriceInc: null }],
	removeSubArticles: ['BIKE.M'],
});
await articles.delete('BIKE'); // 'deleted', or 'hidden' when an invoice uses it
```

`update()` keeps the sub-articles you leave out; one with the code of a deleted sub-article recovers it. Set the
price excluding or including VAT: Twinfield calculates the other.
