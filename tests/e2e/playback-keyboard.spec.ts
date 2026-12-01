import { test, expect } from './helpers/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /先试一页示例/ }).click();
  await expect(page.getByText('已保存到本机谱库', { exact: true })).toBeVisible();
});

test('Space opens and closes focused disclosures without starting playback', async ({ page }) => {
  const play = page.getByRole('button', { name: '播放', exact: true });
  const exportSummary = page.locator('summary').filter({ hasText: '导出乐谱与音频' });
  const exportAction = page.getByRole('button', { name: /^MusicXML/ });

  await expect(exportAction).toBeHidden();
  await exportSummary.focus();
  await page.keyboard.press('Space');
  await expect(exportAction).toBeVisible();
  await expect(play).toBeVisible();
  await expect(exportSummary).toBeFocused();

  await page.keyboard.press('Space');
  await expect(exportAction).toBeHidden();
  await expect(play).toBeVisible();
});

test('a held Space toggles playback only once and a new press pauses', async ({ page }) => {
  const play = page.getByRole('button', { name: '播放', exact: true });
  const pause = page.getByRole('button', { name: '暂停', exact: true });
  await page.getByRole('main').focus();

  await page.keyboard.down('Space');
  await expect(pause).toBeVisible();
  // Playwright marks a second keydown before keyup as auto-repeat.
  await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  await expect(pause).toBeVisible();

  await page.keyboard.press('Space');
  await expect(play).toBeVisible();
});
