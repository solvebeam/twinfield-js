---
title: "Deleted transactions and blocked values"
description: List deleted Twinfield transactions with the reason in JavaScript, and register or remove blocked values on transaction lines.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Deleted Twinfield transactions in JavaScript'
---

[Deleted transactions](https://developers.twinfield.com/documentation/api/transaction-data/deleted-transactions/) are kept with the reason they were deleted, e.g. for a shadow database. [Blocked values](https://developers.twinfield.com/documentation/api/transaction-data/transaction-blocked-value/) are amounts registered as blocked on a transaction line, through the Command & Query service `TransactionBlockedValueService`. It has no read: a blocked value cannot be read back.

```ts
const company = twinfield.company('1000');

for (const { dayBook, number, reason } of await company.deletedTransactions.list({ from: '2026-11-01' })) {
	console.log(dayBook, number, reason);
}

await company.transactionBlockedValues.register('INK', 202600021, 1, '2000.00');
await company.transactionBlockedValues.unregister('INK', 202600021, 1);
```

The line is the ID of a line of the transaction. Refusals throw a `CommandQueryFaultError` with an `errorCode` from `TransactionBlockedValueServiceFaultCode`.
