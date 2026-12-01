# OSMD rendering compatibility regression

Run only the renderer regression, not the full application browser suite:

```sh
npx tsx --test tests/render/open-octave.test.ts
```

The harness launches the installed Chrome channel headlessly (set `SCORECRAFT_BROWSER_PATH` to a Chromium or Chrome executable to use that binary instead), injects the installed OSMD browser bundle, and transpiles the actual display compatibility helper in memory. It starts no server and writes no screenshot. The fixture is a newly authored CC0 two-measure structural study, not copied from a user's music.

OSMD 3 draws an octave shift with no stop marker through the last measure. ScoreCraft still warns the user, because a missing stop marker does not establish the intended range. The test checks both open and closed lines: the bracket is drawn, the cursor reaches the last measure, and the source model's note data and stop markers stay unchanged.

To run all renderer tests, use `npm run test:render`, for example `SCORECRAFT_BROWSER_PATH=/path/to/chrome npm run test:render`. These tests use authored fixtures and do not read a local score library.
