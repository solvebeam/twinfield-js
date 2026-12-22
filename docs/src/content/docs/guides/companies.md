---
title: Offices and companies
description: List and search the Twinfield offices you have access to in JavaScript, and get a client for one company.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield offices and companies in JavaScript'
---

Twinfield calls an administration an office in the XML web services and a company in the newer APIs; they are the
same. Company and user codes are only unique within an organisation.

## Offices

```ts
for (const office of await twinfield.offices.list()) {
	console.log(office.code, office.name, office.companyId, office.country);
}

// Search, page by page or as an async iterator:
const page = await twinfield.offices.search('10*').inCode().limit(25).get(); // { totalRows, items }
for await (const office of twinfield.offices.search('*Holding*').inName()) {
	console.log(office.code);
}

// An office with all its settings:
const office = await twinfield.offices.get('1000');
console.log(office.general.baseCurrency.code, office.vatManagement.taxGroup?.code);
```

`offices.find()` gives `undefined` for an office that does not exist, where `get()` throws an
`OfficeNotFoundError`. Searches work like everywhere else: see [Finder](/guides/finder/).

## Companies

Most web services work on one company. `company()` returns a client for it; the client itself stays as it is. It
takes a code, an office or a company reference:

```ts
const company = twinfield.company('1000'); // or twinfield.company(office)

const office = await company.offices.current();
const companyId = await company.companyId(); // the GUID the REST API needs, looked up once
```

The REST API needs the GUID of the company. An office from `offices.list()` brings it along; otherwise the SDK looks it
up once with the Finder, unless you pass it, e.g. from your own database:
`twinfield.company('1000', 'ffe2c8b3-e7f0-4793-a059-ffbfe3c154a9')`. `withoutCompany()` gives a client without
company.

All clients from one `new Twinfield()` share the token provider, the company GUIDs and `lastRateLimit`.

A call that needs a company on a client without one throws a `CompanyError`. So does an office or company reference
of another organisation than that of the access token; that is checked on the first call.

## Organisation and user

```ts
const organisation = await twinfield.organisation(); // { id, code }
const userCode = await twinfield.userCode(); // e.g. JDOE
const reference = await company.companyReference(); // { organisation, code }
```

They come from the validation of the access token that the SDK does anyway, not from an extra request. Every object the SDK reads
carries its company and organisation, e.g. `summary.company` in search results: use them together as the key in your
own database.
