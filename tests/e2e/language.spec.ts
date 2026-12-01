import { randomUUID } from 'node:crypto';
import { expect, test } from './helpers/test';
import { createAuthoredScoreXml } from './helpers/workspace';

test.describe('Unsupported system language', () => {
  test.use({ locale: 'de-DE', timezoneId: 'UTC' });

  test('falls back to English and formats scan dates in the selected app language', async ({ page }) => {
    const job = {
      id: randomUUID(),
      status: 'done',
      originalName: 'Etüde · 练习曲.pdf',
      createdAt: '2025-01-14T12:00:00Z',
    };
    await page.route('**/api/jobs', (route) => route.fulfill({ json: { jobs: [job], retentionDays: 7 } }));
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('ScoreCraft | Sheet music practice');
    await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('en');
    await page.locator('details.library-management > summary').click();
    await page.getByRole('button', { name: 'Scan archive', exact: true }).click();
    const scan = page.locator(`[data-job-id="${job.id}"]`);
    await expect(scan.getByRole('button', { name: `Open scan: ${job.originalName}` })).toBeVisible();
    await expect(scan.locator('small')).toHaveText('January 14');

    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(scan.getByRole('button', { name: `打开扫描：${job.originalName}` })).toBeVisible();
    await expect(scan.locator('small')).toHaveText('1月14日');
  });
});

test.describe('Simplified Chinese system language', () => {
  test.use({ locale: 'zh-CN' });

  test('opens in Chinese, keeps score data across a switch, and remembers the English override', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page).toHaveTitle('谱间 · ScoreCraft');
    await expect(page.getByRole('heading', { name: '从一页谱开始' })).toBeVisible();
    const selector = page.getByRole('combobox', { name: '语言' });
    await expect(selector).toHaveValue('zh-CN');

    // The title is also a translated UI label. Score metadata must never go through the catalog.
    const title = '当前练习';
    const filename = `${randomUUID()}-乐谱.musicxml`;
    // Leave an ottava line open so the renderer has a live warning to translate.
    const xml = createAuthoredScoreXml(title, { composer: 'Tempo' })
      .replace('<work>', `<!-- ${filename} --><work>`)
      .replace(
        '<note>',
        '<direction><direction-type><octave-shift type="up" size="8"/></direction-type></direction><note>',
      );
    await page.getByLabel('导入乐谱文件').setInputFiles({
      name: filename,
      mimeType: 'application/xml',
      buffer: Buffer.from(xml),
    });
    await expect(page.locator('.score-heading h2')).toHaveText(title);
    await expect(page.getByLabel('乐谱排版兼容提示')).toContainText('有 1 处八度移位线缺少结束标记');
    await page.getByRole('button', { name: '下一小节', exact: true }).click();
    await expect(page.locator('.paper-footer')).toContainText('第 2 / 4 小节');
    await selector.selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.paper-footer')).toContainText('Measure 2 of 4');
    await expect(page.locator('.score-heading h2')).toHaveText(title);
    await expect(page.locator('.score-heading p')).toHaveText('Tempo');
    await expect(page.getByLabel('Score layout warnings')).toContainText('Octave shifts without an end marker: 1.');
    await expect(page.getByRole('button', { name: 'Next measure', exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('en');
    await expect(page.getByRole('heading', { name: 'Start with a score' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    await page.reload();
    await expect(page.getByRole('combobox', { name: '语言' })).toHaveValue('zh-CN');
    await expect(page.getByRole('heading', { name: '从一页谱开始' })).toBeVisible();
  });
});
