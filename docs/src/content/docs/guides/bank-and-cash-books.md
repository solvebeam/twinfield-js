---
title: "Bank books and cash books"
description: Search, read, create and update Twinfield bank books and cash books in JavaScript, the day books of bank and cash transactions.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield bank books and cash books in JavaScript'
---

[Bank books](https://developers.twinfield.com/documentation/api/master-data/bank-book/) and [cash books](https://developers.twinfield.com/documentation/api/master-data/cash-book/) are the day books of the bank and cash transactions, each with its general ledger account.

```ts
const bankBooks = twinfield.company('1000').bankBooks;

for await (const { code, name } of bankBooks.search('*')) console.log(code, name);

const ing = await bankBooks.get('ING'); // BankBookNotFoundError when it does not exist
await bankBooks.create({ code: 'ABN', name: 'ABN AMRO', generalLedgerAccount: '1120' });
await bankBooks.update('ING', { shortName: null, bankAccount: { bic: 'INGBNL2A' } });
```

`update()` reads the book first and sends a command only for what changed: leave a field out to keep it, `null`
removes it. `twinfield.company('1000').cashBooks` works the same, without the bank account.
