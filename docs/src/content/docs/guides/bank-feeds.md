---
title: "Bank feeds"
description: Read the PSD2 bank feeds of Twinfield in JavaScript, and find the bank accounts whose consent is about to expire.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield bank feeds in JavaScript: PSD2 consent'
---

Bank feeds deliver the transactions of a bank account to Twinfield.

```ts
const expiring = twinfield
	.company('1000')
	.bankFeeds.psd2()
	.inAllCompanies()
	.expiresBetween(null, '2026-12-31T00:00:00Z');

for await (const feed of expiring) console.log(feed.account.iban, feed.account.companyCode, 'expires', feed.expiresOn);
```

The PSD2 feeds of the REST API are read-only (scope `readBankAccounts`): the consent of the bank to send the
transactions of an account, and until when it is valid. Without `inAllCompanies()` you get the feeds of the company
of the client. Moments are a `Date` or an ISO string with a time zone; the feeds give them in UTC.
