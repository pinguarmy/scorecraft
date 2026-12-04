import { readFile } from 'node:fs/promises';
import { test, expect } from './helpers/test';
import type { Page } from './helpers/test';
import { readScore } from '../../src/music';
import { ensureNoteCorrection, ensureReviewDetails } from './helpers/workspace';

let run = '';
test.beforeEach(() => {
  run = Math.random().toString(36).slice(2, 8);
});
const mk = (title: string) => ({
  name: `${title}.musicxml`,
  mimeType: 'application/xml',
  buffer: Buffer.from(
    `<score-partwise><work><work-title>${title}</work-title></work><part-list><score-part id="P"><part-name>Piano</part-name></score-part></part-list><part id="P"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>`,
  ),
});

async function importSaved(page: Page, title: string) {
  await page.getByLabel('Import score file').setInputFiles(mk(title));
  // The outgoing document can still say Saved while its replacement is opening.
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await expect(page.locator('.library-save-status')).toContainText('Saved to local library');
}

async function firstNote(page: Page) {
  await ensureNoteCorrection(page);
  await page.locator('#note-select').selectOption({ index: 1 });
  return page.locator('.note-original strong').innerText();
}

async function editPitch(page: Page, midi: string, label: string) {
  await ensureNoteCorrection(page);
  await page.locator('#note-select').selectOption({ index: 1 });
  await page.locator('#correct-pitch').selectOption(midi);
  await page.getByRole('button', { name: 'Apply pitch correction', exact: true }).click();
  await expect(page.getByText(label, { exact: false })).toBeVisible();
}

test('leaving an edited protected preview asks first; clean previews and practice settings do not', async ({
  page,
  context,
}) => {
  await page.goto('/');
  for (const name of [`Leave A ${run}`, `Leave B ${run}`]) {
    await importSaved(page, name);
  }
  const { documents } = await page.request.get('/api/library').then((r) => r.json());
  const id = documents.find((item: { title: string }) => item.title === `Leave A ${run}`).id;
  const endpoint = `/api/library/${encodeURIComponent(id)}`;
  const saved = await page.request.get(endpoint).then((r) => r.json());

  const p = await context.newPage();
  await p.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
  });
  let writes = 0;
  await p.route('**/api/library/**', async (route) => {
    if (['PUT', 'PATCH'].includes(route.request().method())) writes++;
    await route.continue();
  });
  let beforeUnloadPrompts = 0;
  p.on('dialog', async (dialog) => {
    if (dialog.type() === 'beforeunload') beforeUnloadPrompts++;
    await dialog.dismiss();
  });
  await p.goto('/');
  const openA = p.getByRole('button', { name: `Open score: Leave A ${run}` });
  const openB = p.getByRole('button', { name: `Open score: Leave B ${run}` });
  const dialog = p.getByRole('dialog', { name: 'Leave without keeping your changes?' });
  const heading = p.locator('.score-heading h2');

  // A clean preview, even with a changed practice tempo, moves on without a prompt.
  await openA.click();
  await expect(heading).toHaveText(`Leave A ${run}`);
  await expect(p.locator('.library-save-status')).toContainText('will not be saved to the library');
  await p.locator('#tempo').fill('60');
  await openB.click();
  await expect(heading).toHaveText(`Leave B ${run}`);
  await expect(dialog).toHaveCount(0);

  // An edited preview asks. Escape keeps the score and the edit.
  await openA.click();
  await expect(heading).toHaveText(`Leave A ${run}`);
  await ensureReviewDetails(p);
  await editPitch(p, '67', 'Changed C4 to G4');
  await openB.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Back to the score' })).toBeFocused();
  // Clicking the explanation moves focus off the button, but the score is still behind a modal.
  const position = p.getByLabel('Playback position', { exact: true });
  const before = await position.inputValue();
  await dialog.locator('#preview-leave-text').click();
  await p.keyboard.press('ArrowRight');
  await expect(position).toHaveValue(before);
  await p.keyboard.press('?');
  await expect(p.locator('dialog[open]')).toHaveCount(1);
  await p.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(heading).toHaveText(`Leave A ${run}`);
  expect(await firstNote(p)).toBe('G4');

  // Reopening the same score asks too. Download the backup, then the same edit no longer asks.
  await openA.click();
  await expect(dialog).toBeVisible();
  const pendingDownload = p.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download MusicXML backup' }).click();
  const backup = await readScore(await readFile((await (await pendingDownload).path())!));
  expect(backup.parts[0].notes[0].midi).toBe(67);
  await expect(dialog.getByRole('status')).toContainText(`Downloaded Leave A ${run}.musicxml`);
  await dialog.getByRole('button', { name: 'Back to the score' }).click();
  await openB.click();
  await expect(heading).toHaveText(`Leave B ${run}`);
  await expect(dialog).toHaveCount(0);

  // Editing again after the backup is at risk again; discarding returns to the saved copy.
  await openA.click();
  await expect(heading).toHaveText(`Leave A ${run}`);
  await editPitch(p, '67', 'Changed C4 to G4');
  await p.getByRole('button', { name: 'Download MusicXML backup' }).click();
  await editPitch(p, '69', 'Changed G4 to A4');
  await openA.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Discard changes and continue' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(heading).toHaveText(`Leave A ${run}`);
  await expect.poll(() => firstNote(p)).toBe('C4');
  await expect(p.locator('.library-save-status')).toContainText('will not be saved to the library');

  // Reload warns only while the edit is at risk (this XML differs from the earlier backup).
  await editPitch(p, '71', 'Changed C4 to B4');
  await p.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    (window as unknown as { __prevented: boolean }).__prevented = !window.dispatchEvent(event);
  });
  expect(await p.evaluate(() => (window as unknown as { __prevented: boolean }).__prevented)).toBe(true);
  expect(beforeUnloadPrompts).toBe(0);

  expect(writes).toBe(0);
  const unchanged = await page.request.get(endpoint).then((r) => r.json());
  expect(unchanged.xml).toBe(saved.xml);
  expect(unchanged.updatedAt).toBe(saved.updatedAt);
});

test('editable library scores never get the leave prompt', async ({ page }) => {
  await page.goto('/');
  await importSaved(page, `Editable A ${run}`);
  await importSaved(page, `Editable B ${run}`);
  await page.getByRole('button', { name: `Open score: Editable A ${run}` }).click();
  await expect(page.locator('.score-heading h2')).toHaveText(`Editable A ${run}`);
  await editPitch(page, '67', 'Changed C4 to G4');
  await page.getByRole('button', { name: `Open score: Editable B ${run}` }).click();
  await expect(page.locator('.score-heading h2')).toHaveText(`Editable B ${run}`);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the leave prompt is available in Chinese', async ({ page, context }) => {
  await page.goto('/');
  for (const name of [`Leave 甲${run}`, `Leave 乙${run}`]) {
    await importSaved(page, name);
  }
  const p = await context.newPage();
  await p.addInitScript(() => {
    localStorage.setItem('scorecraft.locale', 'zh-CN');
    IDBFactory.prototype.open = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
  });
  await p.goto('/');
  await p.getByRole('button', { name: new RegExp(`Leave 甲${run}`) }).click();
  await expect(p.locator('.score-heading h2')).toHaveText(`Leave 甲${run}`);
  await p.locator('details.review-settings > summary').click();
  await p.locator('#note-select').selectOption({ index: 1 });
  await p.locator('#correct-pitch').selectOption('67');
  await p.getByRole('button', { name: '应用音高校正', exact: true }).click();
  await p.getByRole('button', { name: new RegExp(`Leave 乙${run}`) }).click();
  const dialog = p.getByRole('dialog', { name: '不保留更改就离开吗？' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: '回到乐谱' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '放弃更改并继续' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '下载 MusicXML 备份' })).toBeVisible();
});
