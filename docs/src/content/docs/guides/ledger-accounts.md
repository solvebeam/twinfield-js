---
title: "Ledger accounts"
description: Read Twinfield ledger accounts with their GUIDs on the REST API in JavaScript, to turn the GUIDs of other endpoints into codes.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield ledger accounts on the REST API'
---

Ledger accounts on the REST API, read-only, by GUID.

```ts
const ledgerAccounts = twinfield.company('1000').ledgerAccounts;

for await (const account of ledgerAccounts.search('80*').types('profitAndLoss').orderByCode()) {
	console.log(account.id, account.code, account.name, account.subAnalysis);
}

const account = await ledgerAccounts.get('71106920-53fc-46d6-9e7f-f6d388454455');
```

The ledger accounts of the REST API are read-only (scope `readBookkeeping`): the general ledger accounts and other dimensions (`debtor`,
`creditor`, `costCenter`, …) with their GUIDs. Use them to turn the GUIDs of other REST endpoints, such as the
account of a VAT code or a budget line, into codes. For everything else use `balanceSheetAccounts` and
`profitAndLossAccounts`, see [Dimensions](/guides/dimensions/).
