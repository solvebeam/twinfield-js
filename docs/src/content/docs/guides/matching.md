---
title: "Matching"
description: Match Twinfield transaction lines, such as an invoice and its payment, in JavaScript, undo a match and read the audit trail.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield matching in JavaScript'
---

[Matching](https://developers.twinfield.com/documentation/api/miscellaneous/matching/) (afletteren) links existing
transaction lines with each other, e.g. a sales invoice and its payment: fully, partly, or with a discount, write-off
or exchange rate difference:

```ts
import { MatchCode } from '@solvebeam/twinfield';

const matching = twinfield.company('1000').matching;

await matching.match({
	matchCode: MatchCode.Customers,
	matchDate: '2026-11-10',
	lines: [
		{ dayBook: 'KAS', number: 202600014, line: 2 },
		{ dayBook: 'VRK', number: 202600070, line: 1, writeOff: { type: 'discount', amount: '2.00' } },
	],
});
await matching.undo('DEB', '1000', 12); // the match number is in browse data and the audit trail

for await (const event of matching.auditTrailSince('2026-11-01T00:00:00Z')) {
	console.log(event.eventType, event.matchNumber, event.lines);
}
```

A `TransactionLineReference` from browse data can be a line as it is. An unknown match number throws a
`MatchNotFoundError`, other refusals a `MatchingError`.
