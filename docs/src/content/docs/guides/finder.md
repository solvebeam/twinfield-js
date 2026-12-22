---
title: Finder
description: Search Twinfield master data in JavaScript with the Finder, with options, paging, other companies and errors.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield Finder in JavaScript: search master data'
---

The [Finder](https://developers.twinfield.com/documentation/api/miscellaneous/finder/) (`finder.asmx`, method
`Search`) searches master data by code and name: dimensions, VAT codes, currencies, periods, users and more. The
resources use it for their `search()`, e.g. `twinfield.company('1000').customers.search('10*')`. For the other Finder
types, use `finder()` directly.

## Resource searches

A `search()` of a resource gives an immutable `CodeNameSearch`: every method returns a new search. It maps the rows to
summaries and has methods for the Finder options, e.g. `inCode()`, `inName()`, `inBankAccount()`, `modifiedSince()`,
`includeHidden()` and `vatType()`.

```ts
const customers = twinfield.company('1000').customers;

// One page: { totalRows, items }
const page = await customers.search('10*').inCode().limit(25).offset(50).get();

// All pages, fetched while you iterate:
for await (const { code, name } of customers.search('*Example*').inName()) {
	console.log(code, name);
}

const all = await customers.search().toArray();
const count = await customers.search('1*').count(); // one request for a single row
```

`finderQuery` gives the underlying `FinderQuery`.

## Any Finder type

`finder()` starts an immutable `FinderQuery` for a `FinderType`:

```ts
import { FinderType } from '@solvebeam/twinfield';

const result = await twinfield
	.company('1000')
	.finder(FinderType.Dimensions)
	.pattern('13*') // * matches anything, ? one character
	.field(2) // 0 code and name (default); other values depend on the type
	.option('dimtype', 'DEB') // any Finder option
	.limit(10) // rows per page
	.offset(20) // rows to skip
	.get();

console.log(result.totalRows);

for (const [code, name] of result.rows) {
	console.log(code, name);
}
```

`get()` returns one page as a `FinderResult` with `totalRows` (over all pages), `columns`, `rows` and the warnings in
`messages`. `all()` goes through all pages, fetching the next page only when you get there. Column names are in the
language of the user (`Naam`, `Name`), so read values by position.

`FinderType` has the types of the documentation, e.g. `Articles` (`ART`), `CashbooksAndBanks` (`BNK`),
`Countries` (`CTR`), `Currencies` (`CUR`), `Dimensions` (`DIM`), `Offices` (`OFF`), `Periods` (`PRD`), `Users`
(`USR`) and `VatCodes` (`VAT`).

## Companies

The Finder searches in the company of the client, sent in the SOAP header. To search in another company, use
`company()`:

```ts
await twinfield.company('1000').finder(FinderType.VatCodes).company('1001').get();
await twinfield.company('1000').vatCodes.search().company('1001').toArray();
```

This sends the Finder option `company`. Twinfield still accepts the deprecated option `office`, but refuses both
together; the SDK throws a `TypeError` before sending.

### All companies

`inAllCompanies()` (or `allCompanies()` on a `FinderQuery`) sends `company=*`: one search over all companies the user
has access to. Twinfield adds two columns to every row, the company code and the company ID, and the SDK gives every
summary its own `company`:

```ts
for await (const summary of twinfield.company('1000').vatCodes.search().inAllCompanies()) {
	console.log(summary.company.code, summary.code);
}
```

This works for dimensions, VAT codes, bank books, cash books, currencies and dimension types. Other types ignore
`company=*`, so `inAllCompanies()` refuses them with a `TypeError`. Together with `inBankAccount()` Twinfield fails
with a server error, so that is refused too.

### Changes in a whole organisation

With `modifiedSince()`, one search gives everything that changed in all companies of the organisation, e.g. for a
shadow database of the master data:

```ts
const changed = twinfield.company('1000').customers.search().inAllCompanies().modifiedSince('2026-10-01');

for await (const summary of changed) {
	// Read the full customer only for what changed.
	const customer = await twinfield.company(summary.company).customers.get(summary.code);
}
```

`modifiedSince()` takes a date or date-time in the local time of Twinfield, like the dates the SDK reads. Since the
[rate limits](/guides/rate-limits/) this matters: a Finder search costs 1 API credit, so one search over all companies
is much cheaper than one per company.

## Errors

When Twinfield refuses a search, e.g. an option the type doesn't support, `get()` and `all()` throw a `FinderError`
with the messages of Twinfield:

```ts
import { FinderError, FinderErrorCode, FinderType } from '@solvebeam/twinfield';

try {
	await twinfield.company('1000').finder(FinderType.SubItems).get();
} catch (error) {
	if (error instanceof FinderError && error.messages[0]?.code === FinderErrorCode.OptionMandatory) {
		console.log('Missing option', error.messages[0].parameters[0]); // article
	}
}
```

`text` is in the language of the user; use `code` to act on it. For a code that Twinfield added after your version of
the SDK, `code` is the code as Twinfield sent it.
