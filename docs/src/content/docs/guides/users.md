---
title: "Users"
description: Read, create, change and delete the users of a Twinfield organisation in JavaScript, with their role and company access.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Twinfield users in JavaScript: roles and access'
---

[Users](https://developers.twinfield.com/documentation/api/master-data/users/) of the organisation: who may log in,
with which role, and to which companies. Users belong to the organisation, but Twinfield needs a company in the
request: any company works.

```ts
import { isUserDisabledAt, userHasAccessTo } from '@solvebeam/twinfield';

const users = twinfield.company('1000').users;

for (const summary of await users.list()) console.log(summary.code, summary.name);

const me = await users.current(); // the user of the access token
const jdoe = await users.get('JDOE');
console.log(jdoe.role.name, userHasAccessTo(jdoe, '1001'), isUserDisabledAt(jdoe, '2026-12-10'));

await users.create({
	code: 'JSMITH',
	name: 'Jane Smith',
	email: 'jane.smith@example.com',
	type: 'regular',
	culture: 'nl-NL',
	role: 'LVL1',
	companies: ['1000', '1001'],
	defaultCompany: '1000',
	invite: true,
});
await users.update('JDOE', { weekHours: 32, grantAccessTo: ['1002'], disabled: { from: '2027-01-01' } });
await users.delete('JDOE', { reason: 'noLongerOperative', comment: 'Left the company' }); // 'deleted' or 'hidden'
```

Only the settings you give are sent; `null` clears one. `update()` sends the current settings with the changes.
A new user can cost money: Twinfield charges per user, depending on the subscription and the role
(`acceptExtraCost`).
