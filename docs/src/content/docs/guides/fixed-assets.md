---
title: "Fixed assets"
description: Read Twinfield fixed assets in JavaScript on the REST API, and use the classic fixed assets with their asset methods.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield fixed assets in JavaScript'
---

The new fixed assets module is on the REST API (scope `readFixedAssets`) and read-only:

```ts
const fixedAssets = twinfield.company('1000').fixedAssets;

for await (const asset of fixedAssets.search().status('active').regime('fiscal')) {
	console.log(asset.code, asset.description, asset.netBookValue);
}

const asset = await fixedAssets.get(id); // depreciation per regime, classes, cost centers, …
const history = await fixedAssets.actions(id); // created, depreciated, disposed, … with their transactions
const classes = await fixedAssets.classes().toArray();

const reportId = await fixedAssets.queueReconciliationReport({ period: '2026/12', regime: 'fiscal' });
if (await fixedAssets.isReconciliationReportReady(reportId)) {
	const report = await fixedAssets.downloadReconciliationReport(reportId);
}
```

The classic fixed assets module (dimension type `AST`, XML web services) shares no data with it. It has its own
resources, `classicFixedAssets` and `classicAssetMethods`:

```ts
const company = twinfield.company('1000');

await company.classicAssetMethods.create({
	code: 'VAN',
	name: 'Vans 5 years linear',
	calculation: { method: 'linear', periods: 60 },
	balanceAccounts: { purchaseValue: '0300', depreciation: '0310' },
	profitLossAccounts: { depreciation: '4730' },
});

const asset = await company.classicFixedAssets.create({
	name: 'Delivery van', // no code: Twinfield gives the next free one
	method: 'VAN',
	costCenter: '00000',
	purchaseDate: '2026-03-15',
	depreciateFrom: '2026/04',
});
await company.classicFixedAssets.update(asset.code, { residualValue: '2500.00' });
```

`update()` of a fixed asset sends only the changes. Twinfield locks some settings, e.g. the begin period of an active
asset (`asset.lockedFields`); changing one throws `ClassicFixedAssetLockedError` before anything is sent.
