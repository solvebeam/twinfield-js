---
title: "Periods"
description: Read the years and periods of a Twinfield company in JavaScript, check whether a period is open, and open or close it.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield periods in JavaScript: open and close'
---

The [periods](https://developers.twinfield.com/documentation/api/miscellaneous/periods/) of a company per year, with their names, end dates and whether they are open. `periods` uses the Command & Query web service `PeriodService`.

```ts
const periods = twinfield.company('1000').periods;

await periods.years(); // [2024, 2025]
for (const { period, name, endDate, open } of await periods.list(2025)) {
	console.log(formatPeriod(period), name, endDate, open);
}
if (!(await periods.get('2025/01')).open) await periods.open('2025/01');
```

A period is plain data, `{ year, number }`. Build it with `periodOf(2025, 1)` or `parsePeriod('2025/01')`; the
methods also take the string.
