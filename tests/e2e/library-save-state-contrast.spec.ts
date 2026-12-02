import { test, expect, type Page } from './helpers/test';
import { ensureSampleScores } from './helpers/workspace';

// A score whose save failed is listed as "Not saved" with an "Unsaved" badge. Both are small
// informational text and must reach WCAG 4.5:1 on the row they sit on, selected or not. The failure
// is a real rejected library write, so the unsaved row comes from the app itself.

const copy = {
  en: { state: 'Not saved', badge: 'Unsaved', sample: /Try a sample score/, retry: 'Retry save', saved: 'Saved' },
  'zh-CN': { state: '未保存', badge: '未保存', sample: /先试一页示例/, retry: '重试保存', saved: '已保存' },
};

const xml = (title: string) =>
  `<score-partwise><work><work-title>${title}</work-title></work><part-list><score-part id="P"><part-name>Piano</part-name></score-part></part-list><part id="P"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>`;

async function ratioOf(page: Page, selector: string) {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const parse = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
      const channel = (value: number) => {
        const v = value / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      const luminance = ([r, g, b]: number[]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      let background = [255, 255, 255];
      for (let node: Element | null = element; node; node = node.parentElement) {
        const [r, g, b, a = 1] = parse(getComputedStyle(node).backgroundColor);
        if (a === 1) {
          background = [r, g, b];
          break;
        }
      }
      const [x, y] = [luminance(parse(getComputedStyle(element).color)), luminance(background)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    });
}

for (const language of ['en', 'zh-CN'] as const) {
  test(`${language}: a failed save reads "not saved" at 4.5:1 selected and unselected, and retry still works`, async ({
    page,
  }) => {
    const names = copy[language];
    const title = `Save contrast ${language} ${Date.now()}`;
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    await page.locator('.masthead select').selectOption(language);
    await page.route('**/api/library/**', async (route) => {
      if (route.request().method() === 'PUT')
        await route.fulfill({ status: 507, contentType: 'application/json', body: '{"message":"Disk full"}' });
      else await route.continue();
    });
    await page
      .locator('input[type=file]')
      .first()
      .setInputFiles({ name: `${title}.musicxml`, mimeType: 'application/xml', buffer: Buffer.from(xml(title)) });
    const row = page.locator('.saved-document-list button').filter({ hasText: title });
    await expect(row.locator('.unsaved-badge')).toHaveText(names.badge);
    await expect(row.locator('small.library-state-unsaved')).toHaveText(names.state);

    // Selected row: the open score.
    await expect(row).toHaveClass(/active/);
    const stateSelector = '.recent-item.active small.library-state-unsaved';
    expect(await ratioOf(page, stateSelector)).toBeGreaterThanOrEqual(4.5);
    expect(await ratioOf(page, '.recent-item.active .unsaved-badge')).toBeGreaterThanOrEqual(4.5);

    // Unselected row: open another score; the failed one stays listed.
    await ensureSampleScores(page);
    await page.getByRole('button', { name: names.sample }).first().click();
    await expect(row).not.toHaveClass(/active/);
    expect(await ratioOf(page, '.recent-item:not(.active) small.library-state-unsaved')).toBeGreaterThanOrEqual(4.5);
    expect(await ratioOf(page, '.recent-item:not(.active) .unsaved-badge')).toBeGreaterThanOrEqual(4.5);

    // The row keeps its keyboard focus ring and opening it still offers retry.
    await row.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(row).toBeFocused();
    expect(await row.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
    await page.unroute('**/api/library/**');
    await row.click();
    await page.getByRole('button', { name: names.retry, exact: true }).click();
    await expect(page.locator('.library-save-status')).not.toHaveClass(/error/);
    await expect(row.locator('.unsaved-badge')).toHaveCount(0);
    // A saved score keeps the shared quiet label colour: only the unsaved state is darker.
    await expect(row.locator('small').first()).toHaveText(names.saved);
    await expect(row.locator('small.library-state-unsaved')).toHaveCount(0);
  });
}
