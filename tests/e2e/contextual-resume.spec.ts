import { randomUUID } from 'node:crypto';
import type { RecentDocument } from '../../src/practice/session';
import { expect, test, type Page } from './helpers/test';
import { createAuthoredScoreXml, ensureRangeFields, openTempoPresets } from './helpers/workspace';

const key = 'scorecraft.last-open.v1';

async function leaveDraft(page: Page, document: RecentDocument, knownUpdatedAt: number) {
  await page.evaluate(
    (entry) =>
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
          tx.objectStore('pending-documents').put(entry);
        };
      }),
    { id: document.id, document, revision: 100, knownUpdatedAt },
  );
}

async function importScore(page: Page, title: string, composer: string, source: string) {
  const xml = createAuthoredScoreXml(title, { composer, measures: 16 }).replace(
    '<measure number="1">',
    '<measure number="1"><direction><direction-type><words>Review fixture</words></direction-type><sound tempo="96"/></direction>',
  );
  await page.getByLabel('Import score file').setInputFiles({
    name: source,
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect
    .poll(async () => {
      const { documents } = await page.request.get('/api/library').then((response) => response.json());
      return documents.some(
        (item: { source: string; composer: string }) => item.source === source && item.composer === composer,
      );
    })
    .toBe(true);
}

test('resumes the last opened score, not the newest score, with saved context and no autoplay', async ({ context }) => {
  const stamp = randomUUID().slice(0, 8);
  const title = `Sonatina in C ${stamp}`;
  const sources = [`studio-${stamp}.musicxml`, `recital-${stamp}.musicxml`];
  let page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/');
  await expect(button('Import score')).toBeVisible();
  await expect(button('Resume practice')).toHaveCount(0);
  await importScore(page, title, 'Mara Reed', sources[0]);
  await importScore(page, title, 'Nico Lin', sources[1]);
  const last = page.locator('.saved-document-list li').filter({ hasText: sources[0] });
  await expect(page.locator('.saved-document-list li').filter({ hasText: title }).first()).toContainText(sources[1]);
  await last.getByRole('button').click();
  await expect(page.locator('.score-heading')).toContainText('Mara Reed');
  await ensureRangeFields(page);
  await page.getByLabel('Loop start measure', { exact: true }).fill('9');
  await page.getByLabel('Loop end measure', { exact: true }).fill('12');
  await expect(page.locator('.passage-status')).toHaveText('Loop: measures 9–12');
  await openTempoPresets(page);
  await button('Slow to 75% of base tempo').click();
  await expect
    .poll(async () => {
      const { documents } = await page.request.get('/api/library').then((response) => response.json());
      return documents.find((item: { source: string }) => item.source === sources[0])?.practicePreview;
    })
    .toEqual({ tempo: 72, loop: { start: 9, end: 12 } });
  await expect(page.locator('.library-save-status')).toHaveText('Saved to local library');
  const id = await page.evaluate((name) => localStorage.getItem(name), key);
  const saved: RecentDocument & { updatedAt: number } = await page.request
    .get(`/api/library/${encodeURIComponent(id!)}`)
    .then((response) => response.json());
  await page.close();

  for (const width of [1440, 390]) {
    page = await context.newPage();
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    if (width === 390) {
      // Model the close-time no-op snapshot explicitly rather than relying on its race with browser shutdown.
      await page.goto('/');
      await expect(page.locator('.saved-document-list')).toHaveAttribute('aria-busy', 'false');
      await leaveDraft(page, saved, saved.updatedAt);
    }
    const documentGets: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'GET' && new URL(request.url()).pathname.startsWith('/api/library/'))
        documentGets.push(request.url());
    });
    await page.goto('/');
    if (width === 390) await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    const resume = button(width === 390 ? '继续练习' : 'Resume practice');
    await expect(resume).toHaveCount(1);
    await expect(resume).toBeInViewport();
    const card = page.locator('.resume-practice');
    await expect(card).toContainText(`${title}Mara Reed · ${sources[0]}`);
    await expect(card).toContainText(
      width === 390 ? '已保存的练习 · 72 BPM · 循环第 9–12 小节' : 'Saved practice · 72 BPM · loop measures 9–12',
    );
    expect(documentGets).toEqual([]);
    await resume.click();
    await expect(page.locator('.score-heading')).toContainText('Mara Reed');
    await expect(page.locator('.score-render-host')).toHaveAttribute('data-source-measure', '9');
    await expect(page.locator('#tempo')).toHaveValue('72');
    await expect(button(width === 390 ? '播放' : 'Play')).toBeEnabled();
    await expect(resume).toHaveCount(0);
    await page.close();
  }

  page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('.saved-document-list')).toHaveAttribute('aria-busy', 'false');
  await leaveDraft(page, { ...saved, session: { ...saved.session, tempo: 68 } }, saved.updatedAt);
  await page.reload();
  await expect(button('继续练习')).toBeEnabled();
  await expect(page.locator('.resume-practice')).not.toContainText(/(?:68|72) BPM/);
  await page.locator('.library-management > summary').click();
  await button('清除本地历史').click();
  expect(await page.evaluate((name) => localStorage.getItem(name), key)).toBeNull();
  await page.reload();
  await expect(
    page.locator('.saved-document-list li').filter({ hasText: sources[0] }).getByRole('button'),
  ).toBeVisible();
  await expect(button('继续练习')).toHaveCount(0);
});

test('a stale last-open ID does not nominate a different saved score', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem(key, `sha256:${'a'.repeat(64)}`), key);
  await page.goto('/');
  await expect(page.locator('.saved-document-list')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('button', { name: 'Resume practice' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import score', exact: true })).toBeVisible();
});

test('blocked browser storage leaves normal library access available', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage disabled in this test', 'SecurityError');
      },
    });
  });
  await page.goto('/');
  await expect(page.locator('.saved-document-list')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('button', { name: 'Resume practice' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import score', exact: true })).toBeVisible();
  const stamp = randomUUID().slice(0, 8);
  await importScore(page, `Storage study ${stamp}`, 'Mara Reed', `storage-${stamp}.musicxml`);
  await expect(page.locator('.score-heading')).toContainText(`Storage study ${stamp}`);
});
