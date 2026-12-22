---
title: "Currencies"
description: Read, create and change Twinfield currencies in JavaScript, add exchange rates and look up the rate on a date.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield currencies and exchange rates in JavaScript'
---

[Currencies](https://developers.twinfield.com/documentation/api/master-data/currencies/) of the company with their
exchange rates. Rates are strings without trailing zeros (`'1.085'`).

```ts
import { currencyRateOn, latestCurrencyRate } from '@solvebeam/twinfield';

const currencies = twinfield.company('1000').currencies;

for await (const summary of currencies.search()) console.log(summary.code, summary.name);

const usd = await currencies.get('USD');
console.log(currencyRateOn(usd, '2026-03-15')?.rate, latestCurrencyRate(usd)?.startDate);

await currencies.create({
	code: 'GBP',
	name: 'Pound sterling',
	shortName: '£',
	rates: [{ startDate: '2026-01-01', rate: '0.8650' }],
});
await currencies.update('USD', {
	rates: [{ startDate: '2026-10-01', rate: '1.1' }],
	removeRates: ['2026-07-01'],
});
await currencies.delete('GBP');
```

Twinfield has no read for currencies, and saving an unknown code creates it. So `get()`, `update()` and `delete()`
first check in the Finder that the code exists, and `create()` that it does not. `update()` keeps the rates you
leave out.
