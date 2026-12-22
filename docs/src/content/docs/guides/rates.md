---
title: "Rates"
description: Read, create and change the rates of Twinfield Time & Expenses in JavaScript, with their cost and selling prices per date range.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield Time & Expenses rates in JavaScript'
---

[Rates](https://developers.twinfield.com/documentation/api/master-data/rates/) of Time & Expenses: the cost
(internal) and selling (external) price of an hour or of a quantity such as a kilometre, per date range. Prices are
strings with four decimals (`'0.1500'`).

```ts
import { latestRatePrice, ratePriceOn } from '@solvebeam/twinfield';

const rates = twinfield.company('1000').rates;

for await (const summary of rates.search().rateType('quantity')) console.log(summary.code, summary.name);

const consult = await rates.get('CONSULT');
console.log(ratePriceOn(consult, '2026-03-15')?.external, latestRatePrice(consult).from);

await rates.create({
	code: 'KM',
	name: 'Kilometres',
	type: 'quantity',
	prices: [{ from: '2026-01-01', internal: '0.15', external: '0.23' }],
});
// The price without end date ends on 2026-06-30.
await rates.update('CONSULT', { newPrice: { from: '2026-07-01', internal: '60', external: '105' } });
await rates.update('KM', {
	removePrices: ['2026-01-01'],
	prices: [{ from: '2026-02-01', internal: '0.16', external: '0.23' }],
});
await rates.delete('KM'); // 'deleted', or 'hidden' when it is in use
```

`update()` keeps the prices you leave out and saves the prices you read with their line ID, so Twinfield changes
them instead of adding them again. Prices of a rate may not overlap.
