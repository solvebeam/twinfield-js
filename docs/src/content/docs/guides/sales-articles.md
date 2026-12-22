---
title: "Sales articles"
description: "Create, change, import and export Twinfield sales articles in JavaScript: products and services with a price on the REST API."
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield sales articles on the REST API'
---

[Sales articles](https://api.accounting.twinfield.com/Api/swagger/ui/index#!/Sales32Articles) of the REST API (scope `readArticles`, `writeArticles` to change them):
products and services with a price, VAT code and revenue account, by GUID. Prices have four decimals. They are a
separate list from the [articles](/guides/articles/) of the classic invoicing module.

```ts
import { salesArticleInput } from '@solvebeam/twinfield';

const articles = twinfield.company('1000').salesArticles;

for await (const article of articles.search('Bike*').inCulture('nl-NL')) {
	console.log(article.name, article.netPrice);
}

const bike = await articles.create({
	name: 'Bike',
	vatCodeId,
	code: 'BIKE',
	netPrice: '825',
	translations: { 'en-GB': 'Bike' },
});
await articles.update(bike.id, { grossPrice: '998.25' }); // reads first; replaces the net price

const current = await articles.get(bike.id);
// VersionConflictError when it changed since the read
const saved = await articles.save({ ...salesArticleInput(current), name: 'City bike' });
await articles.delete(saved.id, saved.version);

const file = await articles.export('xlsx');
const rows = await articles.import(csv);
const cultures = await articles.cultures(); // en-GB, nl-NL, …
```

Set the net or the gross price: Twinfield calculates the other with the VAT code.
