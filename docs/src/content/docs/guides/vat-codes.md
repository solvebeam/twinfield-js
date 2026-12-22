---
title: "VAT codes"
description: Read, create and change Twinfield VAT codes in JavaScript with their percentages over time, and calculate VAT.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield VAT codes in JavaScript'
---

[VAT codes](https://developers.twinfield.com/documentation/api/master-data/vat/) with their percentages over time and
the accounts the VAT is posted on:

```ts
import { vatCodeInput, vatOn, withNewVatPercentage } from '@solvebeam/twinfield';

const vatCodes = twinfield.company('1000').vatCodes;

for await (const summary of vatCodes.search().vatType('sales')) console.log(summary.code, summary.name);

const vh = await vatCodes.get('VH');
vatOn(vh, '100.00', '2026-03-15'); // '21.00', with the percentage of that date

// A new rate from 1 January, with the accounts of the current one:
await vatCodes.save(withNewVatPercentage(vatCodeInput(vh), { from: '2027-01-01', percentage: '22' }));

await vatCodes.create({
	code: 'VL',
	name: 'BTW laag',
	type: 'sales',
	percentages: [
		{
			from: '2019-01-01',
			percentage: '9',
			accounts: [{ generalLedgerAccount: '1531', vatGroup: { country: 'NL', group: 'NL1B' } }],
		},
	],
});
await vatCodes.delete('VL'); // 'deleted', or 'hidden' when it is in use

// The REST API: GUIDs, translations and invoice texts.
const page = await vatCodes.searchDetails('V*').type('sales').orderByCode().get();
```

Percentages are strings without trailing zeros (`'21'`, `'5.5'`); `applyPercentage()` calculates exactly, rounded
half away from zero to cents. Twinfield replaces all percentages on save, so send them all: `vatCodeInput()` gives
them for a VAT code you read.
