---
title: "Command & Query web services"
description: "Send a query or command to a Command & Query web service that has no resource yet."
---

For services that have no resource yet, `query()` and `process()` send a query or command. Give the fields in
the order of the service's WSDL; `Nil` sends an explicitly empty field:

```ts
const result = await company.query('PeriodService', { type: 'GetYears' }, 'GetYearsResult');
result.ints('Years');

await company.process('PeriodService', { type: 'ClosePeriod', fields: { PeriodNumber: 1, Year: 2025 } });
```
