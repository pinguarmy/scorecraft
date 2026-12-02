import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from './helpers/test';
import { ensureScoreOptions } from './helpers/workspace';

const targets = [
  { measure: 36, beat: 3, voice: 2, pitch: 'E', id: 'p0-m35-n6' },
  { measure: 72, beat: 2, voice: 1, pitch: 'F', id: 'p0-m71-n1' },
];

function scoreXml(title: string, corrected: boolean) {
  const measures = Array.from({ length: 84 }, (_, i) => {
    const measure = i + 1;
    const notes = (voice: number) =>
      [1, 2, 3, 4]
        .map((beat) => {
          const target = targets.find((n) => n.measure === measure && n.beat === beat && n.voice === voice);
          const pitch = (corrected && target?.pitch) || (corrected && measure <= 5 && voice === 1 ? 'D' : 'C');
          return `<note><pitch><step>${pitch}</step><octave>${voice === 1 ? 5 : 4}</octave></pitch><duration>1</duration><voice>${voice}</voice><type>quarter</type></note>`;
        })
        .join('');
    const attributes = i
      ? ''
      : '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>';
    return `<measure number="${measure}">${attributes}${notes(1)}<backup><duration>4</duration></backup>${notes(2)}</measure>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1"><work><work-title>${title}</work-title></work>
<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1">${measures}</part></score-partwise>`;
}

async function openScan(page: Page, followMode: 'scroll' | 'page') {
  const job = randomUUID();
  const title = `Locate test score ${job}`;
  const endpoint = `/api/library/${encodeURIComponent(`job:${job}`)}`;
  await page.route(`**/api/jobs/${job}`, (route) =>
    route.fulfill({ json: { id: job, status: 'done', resultUrl: `/api/jobs/${job}/score`, warnings: [] } }),
  );
  await page.route(`**/api/jobs/${job}/score`, (route) =>
    route.fulfill({ contentType: 'application/vnd.recordare.musicxml+xml', body: scoreXml(title, false) }),
  );
  const seeded = await page.request.put(endpoint, {
    data: {
      id: `job:${job}`,
      title,
      composer: '',
      source: 'scan.pdf',
      jobId: job,
      opened: Date.now(),
      xml: scoreXml(title, true),
      session: { followMode, followEnabled: false },
    },
  });
  expect(seeded.ok()).toBe(true);
  await page.goto('/');
  await page.locator(`li[data-document-id="job:${job}"] button.recent-item`).click();
  await expect(page.locator('.score-render-host')).toHaveAttribute('data-source-measure', '1');
  return endpoint;
}

test('Locate selects exactly the changed note on page two without editing the score', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const endpoint = await openScan(page, 'scroll');
  await page.getByRole('button', { name: /^Review and original/ }).click();
  const changes = page.getByRole('region', { name: 'Changes from the scan result' });
  await page.locator('#note-select').selectOption('p0-m0-n0');
  await page.locator('#correct-pitch').selectOption('76'); // Change D5 to E5, keeping 22 differences.
  await page.getByRole('button', { name: 'Apply pitch correction' }).click();
  const undo = page.locator('.undo-button');
  await expect(undo).toHaveText('Undo correction · 1');
  await expect(page.locator('.library-save-status')).toHaveText('Saved to local library');
  await changes.getByRole('button', { name: 'Next differences' }).click();
  await expect(changes).toContainText('Showing differences 21–22 of 22');
  const before = await page.request.get(endpoint).then((response) => response.json());
  const cursorHost = page.locator('.score-render-host');
  await expect(cursorHost).toHaveAttribute('data-source-measure', '1');

  for (const target of targets) {
    const row = changes.locator(`[data-note-id="${target.id}"]`);
    await expect(row).toContainText(`Measure ${target.measure} · beat ${target.beat} · Piano`);
    const locate = row.getByRole('button', { name: /^Locate / });
    await locate.press('Enter');
    await expect(locate).toBeFocused();
    await expect(cursorHost).toHaveAttribute('data-source-measure', String(target.measure));
    await expect(cursorHost).toHaveAttribute('data-source-beat', String((target.measure - 1) * 4 + target.beat - 1));
    await expect(cursorHost.locator('img[id^="cursorImg"]')).toBeInViewport();
    await expect(page.locator('#note-select')).toHaveValue(target.id);
    await expect(page.locator('.note-original strong')).toHaveText(`${target.pitch}${target.voice === 1 ? 5 : 4}`);
    await expect(undo).toHaveText('Undo correction · 1');
  }

  await expect(changes).toContainText('Showing differences 21–22 of 22');
  await ensureScoreOptions(page);
  await expect(page.getByRole('button', { name: 'Auto-follow score' })).toHaveAttribute('aria-pressed', 'false');
  expect(await page.request.get(endpoint).then((response) => response.json())).toEqual(before);
  await page.screenshot({ path: testInfo.outputPath('locate-desktop.png') });
  await undo.click();
  await expect(page.getByText('Undid the last score edit.')).toBeVisible();
});

for (const width of [320, 390, 768]) {
  test.describe(`Scan review at ${width}px`, () => {
    test.use({ hasTouch: true, viewport: { width, height: 844 } });

    test('Chinese Locate closes the narrow tools sheet, pauses playback and reveals the score page', async ({
      page,
    }, testInfo) => {
      const endpoint = await openScan(page, 'page');
      const before = await page.request.get(endpoint).then((response) => response.json());
      await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
      await page.locator('.transport .play-button').click();
      await expect(page.getByRole('button', { name: '暂停', exact: true })).toBeVisible();
      await page.locator('.review-notice button').first().click();
      const sheet = page.getByRole('dialog');
      const changes = sheet.getByRole('region', { name: '与扫描结果的差异' });
      await changes.getByRole('button', { name: '下一组差异' }).click();
      await expect(changes).toContainText('显示第 21–22 处差异，共 22 处');
      const locate = changes.getByRole('button', { name: /^定位到第 72 小节/ });
      await expect(locate).toHaveText('定位');
      await locate.scrollIntoViewIfNeeded();
      expect((await locate.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      expect(await sheet.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: testInfo.outputPath('locate-mobile-actions.png') });
      await locate.tap();

      await expect(sheet).toBeHidden();
      await expect(page.locator('#score-desk')).toBeFocused();
      const cursorHost = page.locator('.score-render-host');
      await expect(cursorHost).toHaveAttribute('data-source-measure', '72');
      await expect(cursorHost).toHaveAttribute('data-source-beat', '285');
      await expect(cursorHost).not.toHaveAttribute('data-source-page', '1');
      await expect(cursorHost.locator('img[id^="cursorImg"]')).toBeInViewport();
      await expect(page.getByRole('button', { name: '暂停', exact: true })).toHaveCount(0);
      await expect(page.locator('#score-position')).toHaveValue('285');
      const saved = await page.request.get(endpoint).then((response) => response.json());
      expect(saved.xml).toEqual(before.xml);
      expect(saved.session.followEnabled).toBe(false);
      await page.screenshot({ path: testInfo.outputPath('locate-mobile-score.png') });

      await page.getByRole('button', { name: '练习与工具', exact: true }).click();
      await expect(sheet).toBeVisible();
      await expect(sheet.locator('#note-select')).toHaveValue(targets[1].id);
      await expect(sheet.locator('.undo-button')).toBeDisabled();
      await expect(changes).toContainText('显示第 21–22 处差异，共 22 处');
    });
  });
}
