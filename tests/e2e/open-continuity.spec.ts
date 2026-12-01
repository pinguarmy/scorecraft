import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { ensureNoteCorrection } from './helpers/workspace';

const title = 'Open continuity study';
const xml = (step: string) =>
  `<score-partwise><work><work-title>${title}</work-title></work><part-list><score-part id="P"><part-name>Piano</part-name></score-part></part-list><part id="P"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>`;
const original = { name: 'open-continuity.musicxml', mimeType: 'application/xml', buffer: Buffer.from(xml('C')) };

async function syntheticLibrary(page: Page, delayedRead: number, deliverAfterAbort = false) {
  let reads = 0;
  let release!: () => void;
  let started!: () => void;
  const wait = new Promise<void>((resolve) => (release = resolve));
  const pending = new Promise<void>((resolve) => (started = resolve));
  const writes: Array<{ version: string | undefined; tempo: number; xml: string | undefined }> = [];
  let version = 20;
  let id: string | undefined;
  let score = { xml: xml('D'), tempo: 80 };
  // Model a response that has already escaped transport cancellation and still finishes late.
  if (deliverAfterAbort) {
    await page.addInitScript(() => {
      const fetchNormally = window.fetch.bind(window);
      window.fetch = (input, init) => {
        if (typeof input !== 'string' || !input.startsWith('/api/library/') || init?.method) {
          return fetchNormally(input, init);
        }
        return fetchNormally(input, { ...init, signal: undefined });
      };
    });
  }
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = decodeURIComponent(new URL(request.url()).pathname);
    if (path === '/api/health') {
      await route.fulfill({ json: { ok: true, engine: { available: true }, limits: { maxUploadBytes: 20_000_000 } } });
    } else if (path === '/api/jobs') {
      await route.fulfill({ json: { jobs: [] } });
    } else if (path === '/api/library') {
      const documents = id
        ? [{ id, title, source: 'Authored test score', composer: '', opened: 1, updatedAt: version }]
        : [];
      await route.fulfill({ json: { documents } });
    } else if (path.startsWith('/api/library/')) {
      if (request.method() === 'GET') {
        id = path.split('/')[3];
        const late = ++reads === delayedRead;
        const snapshot = {
          id,
          title,
          source: 'Authored test score',
          composer: '',
          opened: 1,
          updatedAt: late && delayedRead === 1 ? 10 : version,
          xml: late && delayedRead === 1 ? xml('C') : score.xml,
          session: { tempo: late && delayedRead === 1 ? 65 : score.tempo },
        };
        if (late) {
          started();
          await wait;
        }
        await route.fulfill({ json: snapshot }).catch((error: unknown) => {
          if (!late || deliverAfterAbort) throw error;
        });
      } else {
        const body = request.postDataJSON();
        const match = request.headers()['if-match'];
        writes.push({ version: match, tempo: body.session.tempo, xml: body.xml });
        if (match !== `"${version}"`) {
          await route.fulfill({ status: 409, json: { message: 'Another window updated this score.' } });
        } else {
          score = { xml: body.xml ?? score.xml, tempo: body.session.tempo };
          await route.fulfill({ json: { updatedAt: ++version, xmlBytes: score.xml.length } });
        }
      }
    } else {
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto('/');
  async function finishLookup() {
    const response = page.waitForResponse((r) => r.url().includes('/api/library/') && r.request().method() === 'GET');
    release();
    await (await response).finished();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  }
  return { finishLookup, releaseLookup: release, pending, writes, saved: () => score, version: () => version };
}

const importScore = (page: Page) => page.getByLabel('Import score file').setInputFiles(original);
const tempo = (page: Page) => page.getByRole('spinbutton', { name: 'Tempo', exact: true });
const status = (page: Page) => page.locator('.library-save-status');

test('a superseded import cannot replace the newer score or roll back its save version', async ({ page }) => {
  const library = await syntheticLibrary(page, 1, true);
  await importScore(page);
  await library.pending;
  await importScore(page);
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await expect(tempo(page)).toHaveValue('80');
  await expect(status(page)).toContainText('Saved to local library');
  const latestVersion = library.version();
  const writesBefore = library.writes.length;
  await library.finishLookup();
  await expect(tempo(page)).toHaveValue('80');
  expect(library.writes).toHaveLength(writesBefore);

  await ensureNoteCorrection(page);
  await page.locator('#note-select').selectOption({ index: 1 });
  await expect(page.locator('.note-original strong')).toHaveText('D4');
  await page.locator('#correct-pitch').selectOption('64');
  await page.getByRole('button', { name: 'Apply pitch correction', exact: true }).click();
  await expect.poll(() => library.writes.at(writesBefore)?.version).toBe(`"${latestVersion}"`);
  await expect(status(page)).toContainText('Saved to local library');
  expect(library.saved().xml).toContain('<step>E</step>');
});

test('a same-score reopen cannot discard a practice change made during its library read', async ({ page }) => {
  const library = await syntheticLibrary(page, 2);
  await importScore(page);
  await expect(tempo(page)).toHaveValue('80');
  await expect(status(page)).toContainText('Saved to local library');
  await importScore(page);
  await library.pending;
  await tempo(page).fill('72');
  await expect.poll(() => library.saved().tempo).toBe(72);
  await expect(status(page)).toContainText('Saved to local library');
  const writesBefore = library.writes.length;
  await library.finishLookup();
  await expect(page.getByRole('button', { name: 'Stop waiting' })).toHaveCount(0);
  await expect(tempo(page)).toHaveValue('72');
  await expect(status(page)).toContainText('Saved to local library');
  expect(library.writes).toHaveLength(writesBefore);
});

test('stop waiting aborts a library lookup without replacing the active score', async ({ page }) => {
  const library = await syntheticLibrary(page, 2);
  await importScore(page);
  await expect(tempo(page)).toHaveValue('80');
  await expect(status(page)).toContainText('Saved to local library');
  const writesBefore = library.writes.length;
  await importScore(page);
  await library.pending;
  const aborted = page.waitForEvent(
    'requestfailed',
    (request) => request.url().includes('/api/library/') && request.method() === 'GET',
  );
  await page.getByRole('button', { name: 'Stop waiting' }).click();
  expect((await aborted).failure()?.errorText).toBe('net::ERR_ABORTED');
  library.releaseLookup();
  await expect(page.getByText('The browser stopped waiting.', { exact: false })).toBeVisible();
  await expect(tempo(page)).toHaveValue('80');
  expect(library.writes).toHaveLength(writesBefore);
});

test('opening after reload restores the outbox snapshot and its save version', async ({ page }) => {
  const library = await syntheticLibrary(page, 0);
  const read = page.waitForResponse((response) => response.url().includes('/api/library/'));
  await importScore(page);
  const loaded = await (await read).json();
  await expect(status(page)).toContainText('Saved to local library');
  const version = library.version();
  const writesBefore = library.writes.length;

  // Leave a newer offline snapshot behind, as a window would after a failed save.
  await page.evaluate(
    ({ document, version }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('scorecraft-library-outbox', 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('pending-documents', 'readwrite');
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
          tx.objectStore('pending-documents').put({ id: document.id, document, revision: 1, knownUpdatedAt: version });
        };
      }),
    { document: { ...loaded, xml: xml('E'), session: { tempo: 72 } }, version },
  );

  await page.reload();
  await page.getByRole('button', { name: `Open score: ${title}`, exact: true }).click();
  await expect(tempo(page)).toHaveValue('72');
  await expect(status(page)).toContainText('Save failed');
  expect(library.writes).toHaveLength(writesBefore);
  await page.getByRole('button', { name: 'Retry save', exact: true }).click();
  await expect.poll(() => library.writes.at(writesBefore)?.version).toBe(`"${version}"`);
  await expect(status(page)).toContainText('Saved to local library');
  expect(library.saved()).toMatchObject({ xml: expect.stringContaining('<step>E</step>'), tempo: 72 });
});
