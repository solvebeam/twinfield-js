---
title: "Electronic bank statements"
description: Import electronic bank statements into Twinfield by IBAN with JavaScript, one or several at a time, and list them by date.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Import bank statements into Twinfield with JavaScript'
---

[Electronic bank statements](https://developers.twinfield.com/documentation/api/transaction-data/electronic-bank-statements/) are imported by IBAN. Twinfield books them on the bank book of that account and allocates the lines, e.g. to a customer.

```ts
const statements = twinfield.company('1000').electronicBankStatements;

const statement = await statements.create({
	iban: 'NL91ABNA0417164300',
	date: '2026-11-09',
	lines: [
		{ debitCredit: 'credit', value: '151.00', description: 'Invoice 2026-0042' },
		{ debitCredit: 'debit', value: '7.50', description: 'Bank costs' },
	],
});
console.log(statement.lines[0]?.dimensions[2]?.code); // the customer Twinfield allocated it to

for (const { bankBook, number, lines } of await statements.list('2026-11-01', '2026-11-30')) {
	console.log(bankBook, number, lines.length);
}
```

`createMany()` imports several statements in one request and gives a result per statement, `created` or `failed`.
