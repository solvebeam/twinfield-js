---
title: XML web services (ProcessXml)
description: Send any request to the Twinfield XML web services from JavaScript, and read the response with a strict reader.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield ProcessXml in JavaScript: XML web services'
---

Most master data and transactions go through the [XML web services](https://developers.twinfield.com/documentation/api/types/xml-web-services/)
(`processxml.asmx`). The resources of the SDK use them for you; for anything without a resource, `processXml()` sends
a request and throws a `ProcessXmlError` when Twinfield did not process it. Read the response with a strict reader,
which puts the path in every error:

```ts
const result = await twinfield
	.company('1000')
	.processXml('<read><type>dimensions</type><office>1000</office><dimtype>DEB</dimtype><code>1000</code></read>');
const customer = result.reader();
console.log(customer.string('name'), customer.child('financials').int('duedays'));

for (const warning of result.warnings()) {
	console.log(warning.path, warning.text); // e.g. transactions/transaction[2]/header/date
}
```

## Building requests

Build requests with `element()`, which escapes text, or pass any XML string. A `null` or `undefined` child is left
out, so optional elements can be written inline. `elementWithAttributes()` adds attributes. Comments and whitespace
between elements are removed before sending.

```ts
import { element } from '@solvebeam/twinfield';

const request = element(
	'read',
	element('type', 'dimensions'),
	element('office', '1000'),
	element('dimtype', 'DEB'),
	element('code', code),
);
const result = await twinfield.company('1000').processXml(request);
```

## Reading responses

`reader()` gives an `XmlReader` on the root element. Its methods throw an `UnexpectedResponseError` with the path when
an element is missing or has another type: `string()`, `int()`, `bool()`, `amount()`, `dateTime()`, `child()` and
`list()`. `nullableString()`, `nullableInt()`, `nullableBool()`, `nullableDate()` and the other `nullable…()` methods
give `null` for an empty value; `nullableChild()` gives `null` for a missing element.

`messages()`, `errors()` and `warnings()` give the messages of Twinfield in the response, each with the path of the
element it is about.

## Dates and amounts

Dates are ISO 8601 strings without time zone (`2026-01-31`, `2026-01-31T09:30:00`), in the local time of
Twinfield, and amounts are strings with two decimals (`'12.50'`), so no precision is lost.
