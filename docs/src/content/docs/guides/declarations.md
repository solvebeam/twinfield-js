---
title: "VAT returns"
description: List Twinfield VAT, ICT and tax group returns in JavaScript, download them as XBRL or XML, and set their status.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield VAT returns in JavaScript: XBRL and status'
---

[Declarations](https://developers.twinfield.com/documentation/api/miscellaneous/declarations/): VAT, ICT and tax
group returns. List them, download them as XBRL or XML, get the payment reference, and set their status:

```ts
import { DeclarationType } from '@solvebeam/twinfield';

const declarations = twinfield.company('1000').declarations;

for (const declaration of await declarations.list({ year: 2026 })) {
	console.log(declaration.id, declaration.name, declaration.status.step);

	if (declaration.type === DeclarationType.VatTurnover) {
		const xbrl = await declarations.vatReturnXbrl(declaration.id); // a standalone XML document
		const reference = await declarations.vatReturnPaymentReference(declaration.id); // or null
	}
}

await declarations.setToSent(2909);
const all = await declarations.allForOrganisation(); // every company the user has access to
```

Twinfield's error messages throw a `DeclarationError` with the messages and their codes, e.g. `InvalidDocumentType`
for the payment reference of an ICT return; an unknown document ID throws a `ClassicServiceFaultError`.
