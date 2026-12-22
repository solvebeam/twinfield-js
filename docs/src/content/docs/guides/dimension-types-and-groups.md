---
title: "Dimension types and groups"
description: Read Twinfield dimension types with their code mask and levels in JavaScript, and create, change and delete dimension groups.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield dimension types and groups in JavaScript'
---

Dimension types (`BAS`, `PNL`, `DEB`, `CRD`, `KPL`, `PRJ`, …) have a code mask, levels and address labels. Dimension groups bundle dimensions, e.g. for reports.

```ts
const company = twinfield.company('1000');

const customers = await company.dimensionTypes.get('DEB');
console.log(customers.mask, customers.levels.financial, customers.addressLabels.field4);
matchesCodeMask(customers.mask, '1010'); // whether a new customer code is allowed
await company.dimensionTypes.update('DEB', { addressLabels: { field6: 'IBAN' } });
await company.dimensionTypes.search().financialLevel(2).toArray(); // CRD, DEB, KPL

await company.dimensionGroups.create({
	code: 'KEY-ACCOUNTS',
	name: 'Key accounts',
	dimensions: [{ type: 'DEB', code: '1000' }],
});
await company.dimensionGroups.update('KEY-ACCOUNTS', { add: [{ type: 'DEB', code: '1001' }] });
await company.dimensionGroups.delete('KEY-ACCOUNTS');
```

Dimension types cannot be created or deleted: only their name, mask and address labels change. Twinfield creates a
dimension group for any unknown code it gets, even in a read, so `get()`, `update()` and `delete()` check the code
in the Finder first. `delete()` empties the group before it deletes it, so no dimension keeps referring to it.
