# How a score moves through ScoreCraft

ScoreCraft has a React interface and a local Express server. The interface reads MusicXML and MXL directly. For a PDF or image, the server queues a scan and runs Audiveris to produce MusicXML. Both imports then use the same display, playback, correction and export code.

The browser version can use a separately installed Audiveris. The desktop app includes its own Java runtime and Audiveris for the target platform. [desktop/main.mjs](../desktop/main.mjs) starts the app; [desktop/engine-launch.mjs](../desktop/engine-launch.mjs) defines the engine paths, Java classpath order and writable directories.

Audiveris stops a whole page when one part, barline, staff or chord is missing, which happens often in real scans. ScoreCraft patches those spots in [desktop/patches/](../desktop/patches) so recognition carries on without the missing piece, guards a spot where pages read side by side could crash the book, and numbers the movements of a run on selected pages, which Audiveris named `mvtnull` so that each overwrote the last. Other patches render PDF pages finer and average them down, and add `ScoreCraftService`, which keeps Audiveris loaded: [resident-engine.ts](../server/resident-engine.ts) sends it one recognition at a time, and the server runs one such Audiveris per recognition the machine has room for (up to three at once). A request may set its own PDF resolution, so rereads at other resolutions use the loaded Audiveris too; engines without the patch run Audiveris separately, as before. [audiveris-overlay.mjs](../scripts/desktop/audiveris-overlay.mjs) compiles the patched classes from the pinned 5.11.0 sources into `scorecraft-audiveris-compat.jar`, which loads ahead of the original Audiveris JARs. Desktop staging builds it for each platform, and `npm run setup:omr` builds it for the source version; after a patch changes, run `npm run setup:omr -- --patch-only`.

## Interface and playback

| Code | Responsibility |
| --- | --- |
| [App.tsx](../src/App.tsx) | Coordinates the open score, switching scores and saving the current practice session. |
| [src/app/](../src/app) | Hooks for opening scores, library saves, playback, practice settings, corrections, instrumentation, exports, scan history and mobile panels. Pure helpers live alongside the hooks. |
| [src/components/](../src/components) | The library sidebar, score, transport controls, scan history and tool panels. [ScoreView.tsx](../src/components/ScoreView.tsx) uses OpenSheetMusicDisplay to render SVG and keep the cursor aligned with the source score. |
| [api/scorecraft.ts](../src/api/scorecraft.ts) | The interface to the local recognition service: health checks, scan jobs and recognition requests. |
| [src/i18n/](../src/i18n) | Selects the interface language. The `catalogs/` directory holds English and Simplified Chinese messages grouped by feature. |
| [music/index.ts](../src/music/index.ts) | Reads MusicXML/MXL and parses pitches, durations, meter and staves. [repeats.ts](../src/music/repeats.ts) maps written measures to playback order, including paired first and second endings on a two-pass repeat. |
| [practice/](../src/practice) | Validates practice sessions, queues library saves and keeps pending changes in a browser outbox. The server uses the same session validation. |
| [src/styles/](../src/styles) | Stylesheets loaded by `index.css`. Their order matters because later rules can override earlier ones. |

An error boundary around the page offers a reload if rendering fails. Web Audio plays the instruments in the browser. Sampled instruments read local recordings; the synthesizer, electronic drums and metronome generate their sounds in code. WAV export renders the selected sounds with offline Web Audio. MIDI contains notes and performance instructions, not recordings.

## Local service

| Code | Responsibility |
| --- | --- |
| [app.ts](../server/app.ts) | Sets up request checks, API routes, static files and error handling. |
| [request-guard.ts](../server/request-guard.ts) | Sets security headers and checks the Host and Origin of local requests. |
| [job-store.ts](../server/job-store.ts) and [recognition-queue.ts](../server/recognition-queue.ts) | Store and recover scan jobs, queue recognition and deduplicate repeated uploads and retries. |
| [routes/](../server/routes) | Handle uploads, PDF retries, job queries and deletion, health checks and licenses. |
| [library.ts](../server/library.ts) | Saves corrected scores and practice settings and detects conflicting saves. |
| [static-files.ts](../server/static-files.ts) | Serves the built interface and sets caching and content security policies. |
| [http-errors.ts](../server/http-errors.ts) | Maps errors to HTTP status codes and consistent responses. |

PDF range retries use one-based, inclusive page numbers from the retained PDF. The service checks the range against the PDF itself, then passes it to Audiveris without cropping the file. Each range has its own recognition profile; repeating the same range can reuse an active or completed result but never an earlier failure. The full original remains available alongside the new scan.

When Audiveris fails on one page, it abandons the whole scan. The engine then keeps what it can. It exports the pages Audiveris finished from its `.omr` archive, one run of consecutive pages at a time, because Audiveris cannot export non-consecutive pages as one score. When every page finished and only the book's last steps failed, it exports them all. It reads each PDF page that stopped partway again on its own, at 400, 250 and then 200 DPI, which often avoids the error. Then [score-assembly.ts](../src/music/score-assembly.ts) joins the pieces in page order. The same step joins the movement files Audiveris writes for indented systems, and merges parts that Audiveris split between systems when a label changes, such as SOPRANO in the first system and S. after it. Parts drawn in the same system, or with different staff counts or conflicting names, never merge. The scan's warnings name the pages that have no staves and the pages that were reread or left out.

A reading that finishes can still be wrong, and how wrong depends on the exact pixels: a small or degraded scan whose rhythm falls apart at Audiveris's 300 DPI often reads cleanly at 250 or 400. Audiveris places every note in time, so a missed dot, flag or note leaves its measure longer or shorter than the time signature. `readingQuality` in score-assembly.ts counts the notes in measures that add up, leaving out a pickup and the last measure. When fewer than 95% of a PDF's notes sit in such measures, the engine reads the weak pages again at 400 and 250 DPI side by side, and keeps, page by page, the reading with the most notes in measures that add up. It cuts readings into pages at their page breaks and movement starts (`splitPages`) and finds each page's sheet in the book Audiveris saved, where a movement that starts within a sheet is a page of its own; consecutive weak sheets are read in one run (`-sheets`), and sheets whose pages already add up are not read again. A reread page stands in for the first reading's own only when its book puts the pages on the same sheets, because a movement found in another place shifts every page after it, and when the pages before it on its sheet hold as many systems, and so does the page itself unless it ends the sheet. Otherwise the reread competes only as a whole, for all the sheets it read, and only when it finished every one of them. A reread of later pages carries no time signature, so it is measured by the one in force where it starts, and the pages are joined without restating what each page opens with. When the pages cannot be matched to sheets, the whole PDF is read again, and a reading with a different number of pages competes as a whole. Notes in measures that do not add up earn a quarter, because most of them are still right and a reading that loses notes must not win just because what is left adds up. Rereads queue for the first free loaded Audiveris. On ScoreCraft's benchmark of 72 book-like scans of Bach chorales (12 chorales, each as six PDFs: vector and scanned at two sizes, and small photographs in color and in black and white), this raised the mean note F1 from 0.82 to 0.98, and for small scans from 0.17 to 0.98. The assembly also replaces a time signature that most measures of a passage contradict, such as a cut-time sign read as 6/4, with the length the measures agree on, and adds one when none was read.

The range regression runs without Audiveris in CI. To also test the real engine, run `SCORECRAFT_REAL_OMR_TEST_BIN="$PWD/.tools/audiveris/launch" npx tsx --test tests/server/pdf-range.test.ts` after setting up Audiveris. The test builds a six-page fixture using invented front and back matter and the repository's public score, then inspects the exported score and the retained original.

## Storage and access

In a source checkout:

- `.data/library` holds scores, corrections and practice settings. A score's identifier comes from the imported content or scan job, so renaming a piece doesn't break its link to practice settings.
- `.data/jobs` holds scan originals, job status and recognition output. Editing a score doesn't change its original. At startup the server removes jobs older than seven days; it doesn't automatically rerun interrupted jobs.
- `SCORECRAFT_DATA_DIR` selects a different data directory inside the project. Browser tests use `.data/e2e` to keep test data separate from a user's library.
- `.tools` holds the optional recognition engine and download cache. The setup script checks pinned downloads against SHA-256 hashes.

The browser keeps a limited recent list and changes waiting to be saved. Clearing browser data doesn't delete the server's library. Back up the library itself, not the browser cache.

The server binds to loopback. Its content security policy permits same-origin scripts and requests. Hashed build files have a long cache lifetime, the page revalidates on each request, and recordings are cached for one hour. The server checks upload size, format and destination path. These checks aren't an operating system sandbox. Without authentication or user isolation, the server must not be exposed as a public upload service.
