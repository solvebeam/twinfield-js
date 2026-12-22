---
title: "Dimensions"
description: Search, read, create, update and delete Twinfield ledger accounts, cost centers, projects and activities in JavaScript.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield dimensions in JavaScript: ledger accounts'
---

General ledger accounts, cost centers, projects and [activities](https://developers.twinfield.com/documentation/api/master-data/activities/) are dimensions of the XML web services. Each has its own resource on a company client.

```ts
const company = twinfield.company('1000');

for await (const { code, name } of company.profitAndLossAccounts.search('8*').inCode()) console.log(code, name);

const account = await company.profitAndLossAccounts.get('8000'); // DimensionNotFoundError when it does not exist
await company.profitAndLossAccounts.create({
	code: '8010',
	name: 'Revenue services',
	vatCode: 'VH',
	subAnalysis: 'required',
	childValidations: [dimensionTypeValidation('KPL')],
});
await company.costCenters.update('100', { name: 'Sales & marketing' });
await company.projects.create({ code: 'P0100', name: 'Website', customer: '1010', rate: 'T001', billable: true });
await company.activities.delete('A002'); // 'deleted', or 'hidden' when it is in use
```

`balanceSheetAccounts`, `profitAndLossAccounts`, `costCenters`, `projects` and `activities` all have `search()`,
`get()`, `find()`, `create()` (refuses a code in use), `update()`, `save()`, `delete()` and `activate()`. `update()`
reads first: leave a field out to keep it, `null` clears it.
