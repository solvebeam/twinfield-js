---
title: "Command & Query web services"
description: Send a query or command from JavaScript to a Twinfield Command & Query web service that has no resource in the SDK yet.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield Command & Query services in JavaScript'
---

For services that have no resource yet, `query()` and `process()` send a query or command. Give the fields in
the order of the service's WSDL; `Nil` sends an explicitly empty field:

```ts
const result = await company.query('PeriodService', { type: 'GetYears' }, 'GetYearsResult');
result.ints('Years');

await company.process('PeriodService', { type: 'ClosePeriod', fields: { PeriodNumber: 1, Year: 2025 } });
```
