import { test, expect } from './helpers/test';
import type { BrowserContext, Route } from '@playwright/test';
import type { Page } from './helpers/test';
import { ensureNoteCorrection } from './helpers/workspace';

const scanId = '0a1b2c3d-1111-4222-8333-444455556666';
let run = '';
test.beforeEach(() => {
  run = Math.random().toString(36).slice(2, 8);
});

const xml = (title: string) =>
  `<score-partwise><work><work-title>${title}</work-title></work><part-list><score-part id="P"><part-name>Piano</part-name></score-part></part-list><part id="P"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>`;
const mk = (title: string) => ({
  name: `${title}.musicxml`,
  mimeType: 'application/xml',
  buffer: Buffer.from(xml(title)),
});

async function editPitch(page: Page, midi: string, label: string) {
  await ensureNoteCorrection(page);
  await page.locator('#note-select').selectOption({ index: 1 });
  await page.locator('#correct-pitch').selectOption(midi);
  await page.getByRole('button', { name: 'Apply pitch correction', exact: true }).click();
  await expect(page.getByText(label, { exact: false })).toBeVisible();
}
async function firstNote(page: Page) {
  await ensureNoteCorrection(page);
  await page.locator('#note-select').selectOption({ index: 1 });
  return page.locator('.note-original strong').innerText();
}

/** Two saved scores on the server, then a tab whose draft storage can be switched on and off. */
async function protectedTab(page: Page, context: BrowserContext, setup?: (p: Page) => Promise<void>) {
  await page.goto('/');
  for (const name of [`Hand A ${run}`, `Hand B ${run}`]) {
    await page.getByLabel('Import score file').setInputFiles(mk(name));
    await expect(page.locator('.score-heading h2')).toHaveText(name);
    await expect(page.locator('.library-save-status')).toContainText('Saved to local library');
  }
  const p = await context.newPage();
  await p.addInitScript(() => {
    const w = window as unknown as { __idbBlocked: boolean };
    w.__idbBlocked = true;
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args: Parameters<IDBFactory['open']>) {
      if (w.__idbBlocked) throw new DOMException('blocked', 'SecurityError');
      return open.apply(this, args);
    };
  });
  await setup?.(p);
  await p.goto('/');
  return p;
}

async function mockScan(p: Page, title: string) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await p.route('**/api/health', (route) =>
    route.fulfill({
      json: { ok: true, engine: { available: true, name: 'test' }, limits: { maxUploadBytes: 20_000_000 } },
    }),
  );
  await p.route('**/api/recognize', (route) => route.fulfill({ json: { id: scanId } }));
  await p.route(`**/api/jobs/${scanId}`, async (route: Route) => {
    if (route.request().method() !== 'GET') return route.continue();
    await gate;
    await route.fulfill({ json: { id: scanId, status: 'done', resultUrl: `/api/jobs/${scanId}/score` } });
  });
  await p.route(`**/api/jobs/${scanId}/score`, (route) =>
    route.fulfill({ contentType: 'application/vnd.recordare.musicxml+xml', body: xml(title) }),
  );
  await p.route(`**/api/jobs/${scanId}/original`, (route) => route.fulfill({ status: 404 }));
  return release;
}

const png = { name: 'page.png', mimeType: 'image/png', buffer: Buffer.from('not really a png') };

test('scan finishing while draft storage is still blocked fails closed and keeps preview edits', async ({
  page,
  context,
}) => {
  let release: () => void = () => {};
  const p = await protectedTab(page, context, async (tab) => {
    release = await mockScan(tab, `Scanned ${run}`);
  });
  await p.getByRole('button', { name: `Open score: Hand A ${run}` }).click();
  await expect(p.locator('.score-heading h2')).toHaveText(`Hand A ${run}`);
  await p.getByLabel('Import score file').setInputFiles(png);
  await editPitch(p, '67', 'Changed C4 to G4');
  release();
  await expect(p.getByRole('alert')).toContainText('Could not check browser drafts');
  await expect(p.locator('.score-heading h2')).toHaveText(`Hand A ${run}`);
  expect(await firstNote(p)).toBe('G4');
});

test('scan finishing after draft storage recovers keeps unbacked preview edits', async ({ page, context }) => {
  let release: () => void = () => {};
  const p = await protectedTab(page, context, async (tab) => {
    release = await mockScan(tab, `Scanned ${run}`);
  });
  await p.getByRole('button', { name: `Open score: Hand A ${run}` }).click();
  await expect(p.locator('.score-heading h2')).toHaveText(`Hand A ${run}`);
  await p.getByLabel('Import score file').setInputFiles(png);
  await editPitch(p, '67', 'Changed C4 to G4');
  await p.evaluate(() => ((window as unknown as { __idbBlocked: boolean }).__idbBlocked = false));
  release();
  await expect(p.getByText('Left your open score as it is', { exact: false })).toBeVisible();
  await expect(p.locator('.score-heading h2')).toHaveText(`Hand A ${run}`);
  expect(await firstNote(p)).toBe('G4');
});

test('a slow saved-score open does not replace a preview edited meanwhile', async ({ page, context }) => {
  const p = await protectedTab(page, context);
  await p.getByRole('button', { name: `Open score: Hand A ${run}` }).click();
  await expect(p.locator('.score-heading h2')).toHaveText(`Hand A ${run}`);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await p.route('**/api/library/*', async (route: Route) => {
    if (route.request().method() !== 'GET') return route.continue();
    await gate;
    await route.continue();
  });
  await p.getByRole('button', { name: `Open score: Hand B ${run}` }).click();
  await editPitch(p, '67', 'Changed C4 to G4');
  release();
  await expect(p.getByText('Left your open score as it is', { exact: false })).toBeVisible();
  await expect(p.locator('.score-heading h2')).toHaveText(`Hand A ${run}`);
  expect(await firstNote(p)).toBe('G4');
});

test('clicking the open preview again while it reloads keeps edits made meanwhile', async ({ page, context }) => {
  const p = await protectedTab(page, context);
  await p.getByRole('button', { name: `Open score: Hand A ${run}` }).click();
  await expect(p.locator('.score-heading h2')).toHaveText(`Hand A ${run}`);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await p.route('**/api/library/*', async (route: Route) => {
    if (route.request().method() !== 'GET') return route.continue();
    await gate;
    await route.continue();
  });
  await p.getByRole('button', { name: `Open score: Hand A ${run}` }).click();
  await editPitch(p, '67', 'Changed C4 to G4');
  release();
  await p.waitForTimeout(800);
  await expect(p.getByText('Left your open score as it is', { exact: false })).toHaveCount(0);
  expect(await firstNote(p)).toBe('G4');
});
