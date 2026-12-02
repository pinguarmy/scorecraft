import { test, expect, type Page } from './helpers/test';

const copy = {
  en: {
    sample: 'Try a sample score',
    shortcuts: 'Keyboard shortcuts',
    heading: 'Keyboard shortcuts',
    close: 'Close keyboard shortcuts',
    back: 'Back to the score',
  },
  'zh-CN': {
    sample: '先试一页示例',
    shortcuts: '键盘快捷键',
    heading: '手不离琴，也能练习',
    close: '关闭快捷键',
    back: '回到乐谱',
  },
};

type Language = keyof typeof copy;

async function openFirstLight(page: Page, language: Language) {
  await page.goto('/');
  await page.locator('.masthead select').selectOption(language);
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  await page.getByRole('button', { name: copy[language].sample }).click();
  await expect(page.locator('.score-heading h2')).toHaveText('First Light · 初光');
  const score = page.locator('.score-render-host svg').first();
  await expect(score).toBeVisible();
  return score;
}

const layouts = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'landscape', width: 844, height: 390 },
];

for (const { name, width, height } of layouts) {
  for (const language of ['en', 'zh-CN'] as const) {
    test(`${name} ${language}: the score fits and shortcuts stay above the desk`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const score = await openFirstLight(page, language);
      const scoreBox = (await score.boundingBox())!;
      expect(scoreBox.width).toBeGreaterThan(0);
      expect(scoreBox.x).toBeGreaterThanOrEqual(0);
      expect(scoreBox.x + scoreBox.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

      const names = copy[language];
      const trigger = page.getByRole('banner').getByRole('button', { name: names.shortcuts, exact: true });
      await trigger.click();
      const dialog = page.getByRole('dialog', { name: names.heading });
      const close = dialog.getByRole('button', { name: names.close });
      const back = dialog.getByRole('button', { name: names.back });
      const scrollArea = dialog.locator('.shortcut-dialog-scroll');
      await expect(close).toBeFocused();
      await expect(close).toBeInViewport({ ratio: 1 });
      await expect(back).toBeInViewport({ ratio: 1 });

      const beforeWheel = await page.evaluate(() => scrollY);
      await page.mouse.move(4, height / 2);
      await page.mouse.wheel(0, 650);
      // Give the compositor a frame to deliver the wheel before comparing scroll positions.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(await page.evaluate(() => scrollY)).toBe(beforeWheel);
      // Attempt to move focus outside the dialog, as a background script could do.
      await page.locator('.masthead select').evaluate((select: HTMLSelectElement) => select.focus());
      await expect(close).toBeFocused();

      await page.keyboard.press('Shift+Tab');
      await expect(back).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(close).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(scrollArea).toBeFocused();
      if (name === 'landscape') {
        await page.keyboard.press('End');
        await expect.poll(() => scrollArea.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
        await expect(close).toBeInViewport({ ratio: 1 });
        await expect(back).toBeInViewport({ ratio: 1 });
      }
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      expect(await page.evaluate(() => scrollY)).toBe(beforeWheel);
    });
  }
}

test('compact tools stay open when shortcuts close and both layers return keyboard focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openFirstLight(page, 'en');
  const tools = page.getByRole('button', { name: 'Practice and tools', exact: true });
  await tools.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Practice and tools' });
  const closeSheet = sheet.getByRole('button', { name: 'Close practice tools' });
  await expect(closeSheet).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  const summary = sheet.locator('.export-settings > summary');
  await expect(summary).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(closeSheet).toBeFocused();
  await sheet.locator('.sound-settings > summary').click();
  const launch = sheet.getByRole('button', { name: 'Keyboard shortcuts ↗' });
  await launch.focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: copy.en.heading });
  await expect(dialog.getByRole('button', { name: copy.en.close })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: copy.en.back })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(sheet).toBeVisible();
  await expect(launch).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(tools).toBeFocused();
});

test('the question-mark shortcut and backdrop dismiss return to the reading position', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openFirstLight(page, 'en');
  const desk = page.locator('#score-desk');
  await desk.focus();
  const before = await page.evaluate(() => scrollY);
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: copy.en.heading });
  await expect(dialog.getByRole('button', { name: copy.en.close })).toBeFocused();
  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();
  await expect(desk).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(before);
});
