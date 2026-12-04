# Contributing to ScoreCraft

Use Node.js 22.13 or later in the 22.x series, or version 24 or later. CI and `.nvmrc` use Node 22. To start the development app:

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:4380>. The [architecture guide](docs/ARCHITECTURE.md) explains where to make changes.

## Before you submit a change

Run `npm run check`. It checks TypeScript types, runs ESLint, executes the music, server and practice tests, then checks that the source archive file list has no private paths. Run `npm run format:check` separately to check Prettier formatting. Keep formatting changes to files you touched.

- For a bug fix, start with a test that reproduces the bug. For a new behavior, add a test for what the user should see or hear.
- If you change the interface or a server endpoint, run the relevant browser tests. Before adding or moving a control, read the [interface rules](docs/UI.md): each control has one home. Keep English and Chinese UI text in sync. Imported titles, part names and lyrics belong to the score; don't translate them as interface text.
- Document changes users will notice in the README or `docs/`. Record the source and license of new dependencies, scores or recordings in [third-party notices](THIRD_PARTY_NOTICES.md).

## Which tests to run

| Command | What it checks |
| --- | --- |
| `npm test` | Music parsing and export in `tests/music`, practice logic in `tests/practice`, and the local service in `tests/server`. Server tests use temporary storage. No browser is needed. |
| `npm run test:render` | [Rendering and cursor regressions](tests/render/README.md) with OpenSheetMusicDisplay in headless Chrome. No app server is needed. |
| `npm run build` | Type checks and the Vite build in `dist/`. Run this before the browser suite. |
| `npm run test:e2e` | Playwright tests against the built app. Real PDF and image recognition tests skip when Audiveris isn't available. |

The rendering and browser suites use an installed Google Chrome by default. To use another Chrome or Chromium binary, set `SCORECRAFT_BROWSER_PATH` to its executable path. Use a UTF-8 locale (for example, `LANG=C.UTF-8` on Linux) for the browser suite.

By default, Playwright starts `npm start` on port 4382 (`SCORECRAFT_E2E_PORT`) and clears the test library in `.data/e2e` at startup. If you set `SCORECRAFT_URL` instead, the tests write scores to the library of **that service**. Point it at a disposable instance, not your practice library.

[CI](.github/workflows/ci.yml) checks formatting, types, lint, unit tests, the manifest, the build, rendering and browser behavior. The [desktop workflow](.github/workflows/desktop-smoke.yml) tests packaged apps separately. A successful test build is not a signed, notarized release. See the [desktop release checks](docs/DESKTOP.md#verify-the-package).

## Keep the source archive public

`npm run package:source` creates `.data/source.zip` from the files tracked by Git (`git ls-files`). Never commit private scores, scan originals, credentials, logs, caches or local build output. The archive reads files from your working tree, so it refuses to build while tracked files have uncommitted changes; commit them first, or pass `-- --allow-dirty` for a local test archive. The file list is written into the archive as `source-files.txt`, and an extracted archive uses that list to package itself again. `npm run check:manifest` confirms that the list can be generated and contains no `.data/`, `evidence/` or `.env` files.

Desktop releases also need matching source packages for bundled third-party tools; see the [redistribution guide](docs/DESKTOP_LICENSES.md).
