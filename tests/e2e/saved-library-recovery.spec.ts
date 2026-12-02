import { test, expect, type Page } from './helpers/test';
import { ensureReviewDetails, ensureNoteCorrection, ensureScoreOptions } from './helpers/workspace';
import type { OutboxEntry, RemoteSavedDocument } from '../../src/practice/library';

const originalXml = (title: string, large = false) => {
  const padding = large ? `<!--${'Large authored padding '.repeat(20000)}-->` : '';
  return `<score-partwise><work><work-title>${title}</work-title></work>${padding}<part-list><score-part id="P"><part-name>Piano</part-name></score-part></part-list><part id="P"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type></note></measure></part></score-partwise>`;
};

async function readOutboxDraft(page: Page, id: string): Promise<OutboxEntry | null> {
  return page.evaluate(
    async (documentId) =>
      new Promise<OutboxEntry | null>((resolve, reject) => {
        const request = indexedDB.open('scorecraft-library-outbox', 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains('pending-documents')) {
            request.result.createObjectStore('pending-documents', { keyPath: 'id' });
          }
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const get = db.transaction('pending-documents', 'readonly').objectStore('pending-documents').get(documentId);
          get.onerror = () => {
            db.close();
            reject(get.error);
          };
          get.onsuccess = () => {
            db.close();
            resolve(get.result ?? null);
          };
        };
      }),
    id,
  );
}

async function readOutboxTempo(page: Page, id: string): Promise<number | null> {
  return (await readOutboxDraft(page, id))?.document.session.tempo ?? null;
}

test('closing a tab during a large score’s first save preserves the full score for retry', async ({ browser }) => {
  const context = await browser.newContext();
  let page = await context.newPage();
  const title = `Delayed large score outbox reload ${Date.now()}`;
  const largeContent = originalXml(title, true);

  // Hold only this tab's first save at fetch. Releasing a routed PUT after close
  // can let it reach the server, which tests a successful save instead of recovery.
  await page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (
        init?.method === 'PUT' &&
        new URL(input instanceof Request ? input.url : String(input), location.href).pathname.startsWith(
          '/api/library/',
        )
      ) {
        document.documentElement.dataset.firstLibraryPut = 'pending';
        return new Promise<Response>(() => {});
      }
      return fetch(input, init);
    };
  });

  // 2. Import large score
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles({
    name: `${title}.musicxml`,
    mimeType: 'application/xml',
    buffer: Buffer.from(largeContent),
  });
  await expect(page.locator('.score-heading h2')).toHaveText(title);

  // Wait until the save has been queued into outbox and PUT started
  await expect(page.locator('html')).toHaveAttribute('data-first-library-put', 'pending');

  // 3. Close the page while request is pending (simulating tab crash/close/reload before completion)
  await page.close();
  const beforeRetry = await context.request.get('/api/library').then((response) => response.json());
  expect(beforeRetry.documents.some((item: { title: string }) => item.title === title)).toBe(false);

  // 4. Open a new page in the same browser context (shares IndexedDB)
  page = await context.newPage();
  await page.goto('/');

  // 5. The pending score appears in My scores with an Unsaved badge after reload.
  const savedList = page.locator('.saved-document-list');
  await expect(savedList).toBeVisible();
  const unsavedButton = page.locator('.saved-document-list button').filter({ hasText: title });
  await expect(unsavedButton).toBeVisible();
  await expect(unsavedButton.locator('.unsaved-badge')).toHaveText('Unsaved');

  // 6. Click to open the recovered unsaved score
  await unsavedButton.click();
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await expect(page.locator('.library-save-status')).toContainText('Save failed');

  // 7. Click retry to persist
  await page.getByRole('button', { name: 'Retry save', exact: true }).click();
  await expect(page.locator('.library-save-status')).toContainText('Saved to local library');

  // 8. Verify on server that the score has been saved and full XML (>350k) is intact
  const list = await page.request.get('/api/library').then((r) => r.json());
  const meta = list.documents.find((d: any) => d.title === title);
  expect(meta).toBeTruthy();
  expect(meta.xmlBytes).toBeGreaterThan(350_000);

  const serverDoc = await page.request.get(`/api/library/${encodeURIComponent(meta.id)}`).then((r) => r.json());
  expect(serverDoc.xml).toContain('Large authored padding');
  expect(serverDoc.title).toBe(title);

  await context.close();
});

test('a stale tab reports a save conflict without overwriting the other tab’s pitch correction', async ({
  browser,
}) => {
  const context = await browser.newContext();
  const pageA = await context.newPage();
  const title = `Concurrency 409 protection ${Date.now()}`;
  const xml = originalXml(title, false);

  // 1. Tab A imports and saves initial score
  await pageA.goto('/');
  await pageA.getByLabel('Import score file').setInputFiles({
    name: `${title}.musicxml`,
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(pageA.locator('.score-heading h2')).toHaveText(title);
  await expect(pageA.locator('.library-save-status')).toContainText('Saved to local library');

  const list = await pageA.request.get('/api/library').then((r) => r.json());
  const meta = list.documents.find((d: any) => d.title === title);
  expect(meta).toBeTruthy();

  // 2. Tab B opens the same saved score at version v1
  const pageB = await context.newPage();
  await pageB.goto('/');
  await pageB.getByRole('button', { name: `Open score: ${title}`, exact: true }).click();
  await expect(pageB.locator('.score-heading h2')).toHaveText(title);
  await expect(pageB.locator('.library-save-status')).toContainText('Saved to local library');

  // 3. Tab A corrects pitch from C4 (60) to D4 (62) and saves to server v2
  await ensureReviewDetails(pageA);
  await ensureNoteCorrection(pageA);
  await pageA.locator('#note-select').selectOption({ index: 1 });
  await pageA.locator('#correct-pitch').selectOption('62');
  await pageA.getByRole('button', { name: 'Apply pitch correction', exact: true }).click();
  await expect(pageA.locator('.library-save-status')).toContainText('Saved to local library');

  // Verify server has Tab A's version with step D
  await expect
    .poll(async () => {
      const doc = await pageA.request.get(`/api/library/${encodeURIComponent(meta.id)}`).then((r) => r.json());
      return doc.xml.includes('<step>D</step>');
    })
    .toBe(true);

  // 4. Tab B (which still has base version before Tab A's edit) edits pitch from C4 (60) to E4 (64)
  await ensureReviewDetails(pageB);
  await ensureNoteCorrection(pageB);
  await pageB.locator('#note-select').selectOption({ index: 1 });
  await pageB.locator('#correct-pitch').selectOption('64');
  const saveResponse = pageB.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/library/${encodeURIComponent(meta.id)}` &&
      response.request().method() === 'PUT',
  );
  await pageB.getByRole('button', { name: 'Apply pitch correction', exact: true }).click();

  // Tab B explains the conflict and offers an explicit overwrite.
  expect((await saveResponse).status()).toBe(409);
  await expect(pageB.locator('.library-save-status')).toContainText('Save conflict');
  await expect(pageB.locator('.library-save-status')).toContainText('Another window updated this score.');
  await expect(pageB.getByRole('button', { name: 'Overwrite saved copy', exact: true })).toBeVisible();

  // 6. Verify server STILL has Tab A's edit (D4), and was NOT overwritten by Tab B
  const serverDoc = await pageB.request.get(`/api/library/${encodeURIComponent(meta.id)}`).then((r) => r.json());
  expect(serverDoc.xml).toContain('<step>D</step>');
  expect(serverDoc.xml).not.toContain('<step>E</step>');

  await context.close();
});

test("a successful save in one window preserves another window's conflicting large-score session for recovery", async ({
  browser,
}) => {
  const context = await browser.newContext();
  const pageA = await context.newPage();
  const title = `Cross-window outbox recovery ${Date.now()}`;
  let releaseA!: () => void;
  const holdAResponse = new Promise<void>((resolve) => {
    releaseA = resolve;
  });
  let savedAOnServer = false;

  try {
    await pageA.goto('/');
    await pageA.getByLabel('Import score file').setInputFiles({
      name: `${title}.musicxml`,
      mimeType: 'application/xml',
      buffer: Buffer.from(originalXml(title, true)),
    });
    await expect(pageA.locator('.score-heading h2')).toHaveText(title);
    await expect(pageA.locator('.library-save-status')).toContainText('Saved to local library');
    const list = await pageA.request.get('/api/library').then((response) => response.json());
    const metadata = list.documents.find((item: { title: string }) => item.title === title);
    expect(metadata).toBeTruthy();

    const pageB = await context.newPage();
    await pageB.goto('/');
    await pageB.getByRole('button', { name: `Open score: ${title}`, exact: true }).click();
    await expect(pageB.locator('.library-save-status')).toContainText('Saved to local library');

    // Persist A on the real server, but hold its browser response. B then writes
    // from the old base version and conflicts while its snapshot is in IndexedDB.
    await pageA.route('**/api/library/**', async (route) => {
      const request = route.request();
      if (request.method() !== 'PATCH') {
        await route.continue();
        return;
      }
      const body = request.postDataJSON();
      if (body?.session?.tempo === 70) {
        const response = await route.fetch();
        savedAOnServer = true;
        await holdAResponse;
        await route.fulfill({ response });
      } else {
        await route.continue();
      }
    });
    await pageA.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('70');
    await expect.poll(() => savedAOnServer).toBe(true);
    await pageB.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('90');
    await expect(pageB.locator('.library-save-status')).toContainText('Save conflict');
    await expect.poll(() => readOutboxTempo(pageB, metadata.id)).toBe(90);

    releaseA();
    await expect(pageA.locator('.library-save-status')).toContainText('Saved to local library');
    await expect.poll(() => readOutboxTempo(pageA, metadata.id)).toBe(90);

    // Large scores have no localStorage fallback: reopening must use B's outbox.
    await pageB.close();
    const restored = await context.newPage();
    await restored.goto('/');
    const unsaved = restored.locator('.saved-document-list button').filter({ hasText: title });
    await expect(unsaved.locator('.unsaved-badge')).toHaveText('Unsaved');
    await unsaved.click();
    await expect(restored.getByRole('spinbutton', { name: 'Tempo', exact: true })).toHaveValue('90');
    await expect(restored.locator('.library-save-status')).toContainText('Save failed');
  } finally {
    releaseA();
    await context.close();
  }
});

test("an unchanged tab's pagehide preserves another tab's draft after that tab closes", async ({ context, page }) => {
  const title = `Two-tab draft recovery ${Date.now()}`;
  const editedTitle = `${title} (edited)`;
  const importPage = await context.newPage();
  await importPage.goto('/');
  await importPage.getByLabel('Import score file').setInputFiles({
    name: `${title}.musicxml`,
    mimeType: 'application/xml',
    buffer: Buffer.from(originalXml(title, true)),
  });
  await expect(importPage.locator('.library-save-status')).toContainText('Saved to local library');
  const { documents } = await context.request.get('/api/library').then((response) => response.json());
  const metadata = documents.find((item: { title: string }) => item.title === title);
  expect(metadata).toBeTruthy();
  const url = `/api/library/${encodeURIComponent(metadata.id)}`;
  const readServer = (): Promise<RemoteSavedDocument> => context.request.get(url).then((response) => response.json());
  const saved = await readServer();
  await importPage.close();

  // Both tabs load the confirmed server copy before B makes changes.
  await page.goto('/');
  await page.getByRole('button', { name: `Open score: ${title}`, exact: true }).click();
  await expect(page.locator('.library-save-status')).toContainText('Saved to local library');
  const pageB = await context.newPage();
  await pageB.goto('/');
  await pageB.getByRole('button', { name: `Open score: ${title}`, exact: true }).click();
  await expect(pageB.locator('.library-save-status')).toContainText('Saved to local library');

  await pageB.route(`**${url}{,/session}`, async (route) => {
    const method = route.request().method();
    if (method === 'PATCH' || method === 'PUT') await route.fulfill({ status: 503 });
    else await route.continue();
  });
  const failedWrite = pageB.waitForResponse(
    (response) => new URL(response.url()).pathname === `${url}/session` && response.status() === 503,
  );
  await pageB.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('90');
  expect((await failedWrite).request().method()).toBe('PATCH');
  await expect(pageB.locator('.library-save-status')).toContainText('Save failed');
  await ensureScoreOptions(pageB);
  await pageB.getByRole('button', { name: 'Edit score title', exact: true }).click();
  await pageB.getByLabel('Score title', { exact: true }).fill(editedTitle);
  await pageB.getByRole('button', { name: 'Save title and composer', exact: true }).click();
  await ensureReviewDetails(pageB);
  await ensureNoteCorrection(pageB);
  await pageB.locator('#note-select').selectOption({ index: 1 });
  await pageB.locator('#correct-pitch').selectOption('64');
  await pageB.getByRole('button', { name: 'Apply pitch correction', exact: true }).click();
  await expect.poll(async () => (await readOutboxDraft(pageB, metadata.id))?.document.xml).toContain('<step>E</step>');
  await pageB.close();

  const draft = (await readOutboxDraft(page, metadata.id))?.document;
  expect(draft?.title).toBe(editedTitle);
  expect(draft?.session.tempo).toBe(90);
  expect(draft?.xml).toContain('<step>E</step>');
  expect(await readServer()).toEqual(saved);

  // Deliver the ordinary lifecycle callback without tearing down A mid-transaction.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  const restored = await context.newPage();
  await restored.goto('/');
  const entry = restored.locator('.saved-document-list button').filter({ hasText: title });
  await entry.click();
  // The large XML rules out browser history as a source of the recovered edits.
  await expect(restored.locator('.score-heading h2')).toHaveText(editedTitle);
  await expect(restored.getByRole('spinbutton', { name: 'Tempo', exact: true })).toHaveValue('90');
  await ensureReviewDetails(restored);
  await ensureNoteCorrection(restored);
  await restored.locator('#note-select').selectOption({ index: 1 });
  await expect(restored.locator('#correct-pitch')).toHaveValue('64');
  expect((await readOutboxDraft(restored, metadata.id))?.document).toEqual(draft);
  expect(await readServer()).toEqual(saved);
});
