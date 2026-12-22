---
title: "Transactions"
description: Create, update, post and read Twinfield journal, sales, purchase, bank and cash transactions in JavaScript.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield transactions in JavaScript: create and post'
---

Journal, sales and purchase transactions are plain objects. The SDK checks them before anything is sent, and
calculates the total line of a sales or purchase invoice from its lines, so the transaction always balances.

```ts
const company = twinfield.company('1000');

const memo = await company.journalTransactions.create({
	dayBook: 'MEMO',
	date: '2026-11-30',
	lines: [
		{ debitCredit: 'debit', dim1: '4008', value: '435.55' },
		{ debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '435.55', invoiceNumber: '11001770' },
	],
});
await company.journalTransactions.update('MEMO', memo.number, { freeText1: 'Correction' });
await company.journalTransactions.post('MEMO', memo.number);

const invoice = await company.salesTransactions.create({
	dayBook: 'VRK',
	customer: '1000',
	invoiceNumber: '2026-0042',
	date: '2026-11-09',
	dueDate: '2026-12-09',
	lines: [{ dim1: '8000', value: '100.00', vatCode: 'VH', vatValue: '21.00' }], // revenue: credit
});
console.log(invoice.value, invoice.total.openBaseValue); // '121.00' '121.00'

for await (const open of company.purchaseTransactions.openInvoices().supplier('2000')) {
	console.log(open.invoiceNumber, open.amount);
}
```

A sales or purchase line without `debitCredit` takes the side of an invoice line (credit for sales, debit for
purchase), and the other side with `creditNote: true`. New transactions are provisional unless you set `final: true`.
`update()` reads the transaction first and keeps what you leave out; `saveMany()` saves several in one request and
gives a result per transaction, `saved` or `failed`. A transaction that does not exist, or was deleted, throws
`TransactionNotFoundError`.

Bank and cash transactions are one statement each. A line is `credit` when money comes in and `debit` when it goes
out; the SDK calculates the total line on the bank or cash account and, with `startValue`, the closing balance:

```ts
await company.bankTransactions.create({
	dayBook: 'BNK',
	account: '1010', // the generalLedgerAccount of the bank book
	date: '2026-11-03',
	statementNumber: 245,
	startValue: '1000.00',
	lines: [{ debitCredit: 'credit', dim1: '1300', dim2: '1000', value: '121.00', invoiceNumber: '2026-0042' }],
});

const reversed = await company.reversalTransactions.postFinal('MEMO', 202600003); // a TransactionReference
const spread = await company.spreadTransactions.postFinal('INK', 202600001, {
	intermediateAccount: '2500',
	startPeriod: '2026/01',
	endPeriod: '2026/12',
});
```

Spread settings with `lines` (`[{ lineId: 2, startPeriod, endPeriod }]`) spread per detail line.
