---
title: "Pay & Collect"
description: Create Twinfield payment and direct debit runs from open invoices in JavaScript, take them through their steps and get the SEPA files.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield Pay & Collect in JavaScript: SEPA files'
---

[Pay & Collect](https://developers.twinfield.com/documentation/api/miscellaneous/pay-and-collect/) creates payment
runs (paying suppliers) and direct debit runs (collecting from customers) from the open invoices, and their SEPA
files:

```ts
const payAndCollect = twinfield.company('1000').payAndCollect;

const { run, messages } = await payAndCollect.create({
	payType: 'SEPANLCT',
	payDate: '2026-11-12',
	period: '2026/11',
	method: 'SummariseAndDeduct',
	maxDueDate: '2026-11-30',
});
let version = await payAndCollect.modify(run, { summaries: [{ id: 3, included: false }] });
version = await payAndCollect.authorise(run, version);
version = await payAndCollect.post(run, version); // can't be undone
const files = await payAndCollect.createFiles(run, version); // files.files: a Uint8Array per file, e.g. SEPA XML
await payAndCollect.finish(run, files.version);
```

Every step that changes a run needs its version (`touched` and `modified`) and returns the new one, with its
warnings; without a version, the version the run was read with is used. Twinfield refuses a step on a run that
someone else changed in between: error messages throw a `PayAndCollectError`.
