---
title: "Time entries"
description: Save hours and quantities on projects in Twinfield Time & Expenses with JavaScript, one entry at a time or many at once.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield time entries in JavaScript'
---

[Time entries](https://developers.twinfield.com/documentation/api/transaction-data/time/) of Time & Expenses: hours and quantities of a user on a project and activity.

```ts
const timeEntries = twinfield.company('1000').timeEntries;

const entry = await timeEntries.save({
	type: 'direct', // or 'indirect', 'personal'
	user: 'JDOE',
	date: '2026-11-10',
	project: 'P0099',
	activity: 'A010',
	lines: [
		{ type: 'time', duration: 240, description: 'Deploy' },
		{ type: 'quantity', quantity: '1.5', rate: 'KM', billable: false },
	],
});
console.log(entry.timeLines[0]?.externalValue, entry.customer, entry.authoriser?.code);

const result = await timeEntries.saveMany([monday, tuesday]);
for (const failed of result.failed) console.log(failed.index, failed.message);
```

`save()` gives the entry back with the values, rates, customer and authoriser that Twinfield added. `saveMany()` sends
all entries in one request; Twinfield saves the valid ones, and the result says per input which. The XML web services
have no read or delete for time entries.
