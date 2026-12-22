---
title: Development and testing
description: Run the checks and tests of the Twinfield JavaScript SDK, try it against your own administration, and work on these docs.
# The title in search results; the heading of the page stays short.
head:
  - tag: title
    content: 'Develop and test the Twinfield JavaScript SDK'
---

## Commands

```sh
npm install
npm run lint            # Biome: formatting and lint rules, some type-aware
npm run typecheck
npm test                # Vitest, with a mocked fetch and XML fixtures
npm run test:coverage   # the same, fails below the coverage thresholds in vitest.config.ts
npm run build
npm run check:package   # publint and attw: are the exports and types right for users of the package?
npm run smoke           # runs the build; also: bun scripts/smoke.mjs, deno run scripts/smoke.mjs
```

The code in `src/` uses web standards only. Node.js APIs are allowed in `src/node/` alone; CI checks this.

## Fixtures

The tests read the recorded SOAP and REST responses from
[`@solvebeam/twinfield-fixtures`](https://github.com/solvebeam/twinfield-fixtures), and the browse definitions from
[`@solvebeam/twinfield-browse-definitions`](https://github.com/solvebeam/twinfield-browse-definitions); the
[PHP SDK](https://github.com/solvebeam/twinfield-php) uses both too. New fixtures are recorded and anonymized with
twinfield-php, released in twinfield-fixtures, and then updated here.

## Live tests

To check the SDK against your own administration, log in once with `npx twf login` (see
[Command line and scripts](/getting-started/command-line/)) and run:

```sh
npm run test:live
```

These tests (`tests/live`) are read-only. Set `TWINFIELD_COMPANY` to pick the company; without a login, the tests are
skipped.

## These docs

The site is built with [Starlight](https://starlight.astro.build/) from the `docs` folder:

```sh
cd docs
npm install
npm run dev     # http://localhost:4321
npm run build
```

`npm run dev` and `npm run build` first copy `examples/**/README.md`, `PORTING.md` and the logos in `images/` into the
site (`scripts/sync-examples.mjs` and `scripts/sync-images.mjs`), so those files stay the single source: edit them, not
the copies. The guides are in `docs/src/content/docs/guides/`. Every push to `main` that changes the docs deploys the
site with GitHub Actions.
