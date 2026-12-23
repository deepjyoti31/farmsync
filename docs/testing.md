# Testing

Three kinds of tests run on every pull request.

| Tests | Command | What they cover |
| --- | --- | --- |
| Unit | `npm test` | Logic in `src/lib`, hooks, forms and pages with a fake Supabase client. Fast; run them while you work. |
| Browser | `npm run e2e` | The production build in a real browser: offline use, saving and sending later, signing in, password reset, languages, totals. |
| Database | `scripts/test-db.sh` | All migrations on an empty database, and who may read and change what. See [database.md](database.md#testing-policies). |

`npm run check` runs lint, typecheck, unit tests and the build. It does not run the browser or database tests.

## Browser tests

Install the browser once, then build and run:

```bash
npx playwright install chromium
```

```bash
npm run e2e
```

While you work on a test, build once with `npm run e2e:build` and run one file:

```bash
npx playwright test offline-saving
```

Add `--headed` to watch it, or `--ui` to step through it. Build again after changing anything in `src` or `public`: the tests open the built app, not the dev server.

### How they work

- `e2e/server.mjs` serves the build together with a stand-in for Supabase, so the tests need no project, keys or connection. It keeps rows in memory, separately for each test's user, so tests can run at the same time.
- It copies the limits of the real one that have caused bugs: at most 1,000 rows per request, and no second row with the same id. It does **not** know about row level security. Anything about permissions belongs in `supabase/tests/rls.test.sql`.
- It refuses filters it does not know, rather than returning everything. Add the filter to `matches` when a page starts using a new one.
- `farmer` from `e2e/fixtures.ts` is a signed-in person with a farm, a field and a cow. `farmer.start(path, rows)` opens the app, `farmer.goOffline()` cuts the connection, and `farmer.rows(table)` shows what reached the server.

- Tests of alerts on phones run in the full Chromium (`channel: 'chromium'`), because the slim one the others use cannot show notifications. `npx playwright install chromium` installs both.

### What to test here

Use a browser test for what unit tests cannot see: the service worker, reloads, a lost connection, moving between pages, and layout. Everything else is faster and clearer as a unit test.

When a bug depends on the build (a page that works in `npm run dev` but not once deployed), a browser test is the only kind that will catch it coming back.

## Texts and languages

`src/locales.test.ts` fails when a language lacks a text. `e2e/languages.spec.ts` opens the everyday screens in Hindi, Arabic and Chinese and fails when it finds a text in English or a page that is wider than the phone. If it reports a name from the test data, add that to `BELONGS` in the test.
