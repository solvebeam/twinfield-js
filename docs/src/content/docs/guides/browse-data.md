---
title: "Browse data"
description: Read Twinfield transaction lines, open items and balances in JavaScript with browse codes, columns and criteria.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield browse data in JavaScript and TypeScript'
---

Financial data such as general ledger transaction lines, open items and balances comes from
[browse data](https://developers.twinfield.com/documentation/api/request-data/browse-data/): a browse code with the
columns you want and selection criteria. The query is immutable, and the rows are read strictly, with the reader for
the type of each column:

```ts
import { BrowseCode } from '@solvebeam/twinfield';

const result = await twinfield
	.company('1000')
	.browse(BrowseCode.GeneralLedgerDetailsV3)
	.columns('fin.trs.head.code', 'fin.trs.head.number', 'fin.trs.line.dim1', 'fin.trs.line.valuesigned')
	.between('fin.trs.head.yearperiod', '2026/00', '2026/55')
	.equal('fin.trs.head.status', 'normal')
	.get();

for (const row of result) {
	console.log(row.string('fin.trs.head.code'), row.int('fin.trs.head.number'), row.amount('fin.trs.line.valuesigned'));
	console.log(row.transactionLine); // { company, dayBook, number, line }, or null for totals
}
```

Always send a criterion on `fin.trs.head.status`: Twinfield does not apply the default criteria of the browse
definition, so you would also get draft transactions, which all have number `-1`. A criterion on a field that is not
a column only selects. For the transactions changed since the last download, use
`betweenDateTimes('fin.trs.head.modified', since, new Date())`; Twinfield uses UTC.

`twinfield.browseDefinitions.get('030_3')` gives the fields of a browse code and which of them can be a criterion;
`browseDefinitions.fields()` the data type of every field and, for fields with a fixed list, the values. The
definitions of all browse codes are also in
[twinfield-browse-definitions](https://github.com/solvebeam/twinfield-browse-definitions).
