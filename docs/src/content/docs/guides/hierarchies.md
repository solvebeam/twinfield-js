---
title: "Reporting structures"
description: Read and change Twinfield reporting structures (hierarchies), such as the RGS, in JavaScript and bind accounts to their nodes.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield reporting structures in JavaScript'
---

[Reporting structures](https://developers.twinfield.com/documentation/api/miscellaneous/hierarchy/) (hierarchies) group accounts into a tree of nodes, e.g. for a management report or the RGS.

```ts
import { addHierarchyNode, changeHierarchyNode, findHierarchyNode, hierarchyTree } from '@solvebeam/twinfield';

const hierarchies = twinfield.company('1000').hierarchies;

for await (const summary of hierarchies.search()) console.log(summary.code, summary.name);
const nodes = await hierarchies.searchNodes('RGS', 'BIVA*').toArray();

const rgs = await hierarchies.get('RGS');
console.log(hierarchyTree(rgs).join('\n'));

const node = findHierarchyNode(rgs, 'A1');
if (node) await hierarchies.bind(node, [{ type: 'BAS', code: '1110', balanceType: 'debit' }]);

let input = addHierarchyNode({ code: 'MGMT', name: 'Management report' }, { code: 'C', name: 'Costs' });
input = addHierarchyNode(input, { code: 'C1', name: 'Staff', accounts: [{ type: 'PNL', code: '4000' }] }, 'C');
await hierarchies.save({ ...input, accessRights: [{ type: 'edit', userCode: 'SUPER' }, { type: 'use' }] });

await hierarchies.update('MGMT', (input) => changeHierarchyNode(input, 'C', (node) => ({ ...node, name: 'Expenses' })));
await hierarchies.hide('MGMT');
```

Reporting structures (`hierarchies.asmx`) belong to the organisation, the accounts bound to their nodes to a company:
`get()`, `bind()` and `unbind()` work on the accounts of the company of the client. `save()` replaces the whole
structure; `update()` reads it first, so the nodes keep their IDs and Twinfield refuses the save (`Touched`) when
someone else changed it in the meantime. Refusals are thrown as `HierarchyError`, with the messages per node.
