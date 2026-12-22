---
title: "Budgets"
description: Read Twinfield budget totals per period and account in JavaScript, and write, copy and spread budget lines on the REST API.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield budgets in JavaScript: totals and lines'
---

[Budgets](https://developers.twinfield.com/documentation/api/master-data/budget/) have totals per period and account on the XML web services, and lines that you can write on the REST API.

```ts
const budgets = twinfield.company('1000').budgets;

for await (const { code, name } of budgets.search()) console.log(code, name);

const totals = await budgets.totals('001', 2025, { by: 'costCenter', periods: { from: 1, to: 6 } });
for (const { period, generalLedgerAccount, dimension2, budget, actual } of totals) {
	console.log(period, generalLedgerAccount, dimension2, budget.total, actual.total);
}
```

Amounts are exact decimal strings, e.g. `-15000.0000`.

On the [REST API](/guides/rest-api/) (scopes `readBudgetScenarios`, `readBudgets` and their `write…` scopes) budgets have a GUID and lines, which you can write, copy, spread, import and export:

```ts
const budget = await budgets.create({ code: '2027', name: 'Budget 2027' });
const key = { period: '2027/01', unitOfMeasure: 'monetary', generalLedgerAccountId } as const;

await budgets.createLine(budget.id, key, '1000.00');
await budgets.copyLines(budget.id, 2026, 2027, '1.03'); // 3% more
for await (const line of budgets.lines(budget.id, 2027).type('monetary')) console.log(line.period, line.debit);
```

`twinfield.company('1000').spreadingTemplates` manages the templates `spread()` uses.
