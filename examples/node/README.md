# Node.js

A script that lists the offices you have access to. It logs in with `defaultCredentials()` from
`@solvebeam/twinfield/node`: the login of `npx twf login`, stored in `~/.config/twinfield/credentials.json`. You need
a Twinfield account, but no client ID of your own.

```sh
npm install
npx twf login      # once: log in with your browser
npm run offices
```

```ts
import { Twinfield } from '@solvebeam/twinfield';
import { defaultCredentials } from '@solvebeam/twinfield/node';

const twinfield = new Twinfield({ tokens: await defaultCredentials() });

for (const office of await twinfield.offices.list()) {
	console.log(office.code, office.name);
}
```

Node.js 22.18 or newer runs the TypeScript file as it is, without a build step. `defaultCredentials()` refreshes the
access token when it expires and writes the new tokens back to the credentials file. In CI, set
`TWINFIELD_REFRESH_TOKEN`, `TWINFIELD_CONNECT_CLIENT_ID` and `TWINFIELD_CONNECT_CLIENT_SECRET` instead.
