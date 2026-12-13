import { test, expect, type Page } from './helpers/test';
import { ensureRangeFields, ensurePlaybackOptions, ensureScoreOptions } from './helpers/workspace';

// Small labels, units and text buttons on the paper workspace must reach WCAG 4.5:1 against the
// surface they sit on. The paper surfaces here are flat colours, so the check reads the computed
// text colour and the nearest opaque ancestor background. It samples a few meaningful controls; it
// does not snapshot the stylesheet.

const copy = {
  en: { sample: 'Try a sample score', metronome: 'Metronome', tools: 'Practice and tools', mute: /^Mute / },
  'zh-CN': { sample: '先试一页示例', metronome: '节拍器', tools: '练习与工具', mute: /^静音 / },
};
type Language = keyof typeof copy;

async function ratioOf(page: Page, selector: string, nth = 0) {
  const label = page.locator(selector).nth(nth);
  await expect(label).toBeVisible();
  return label.evaluate((element) => {
    const parse = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number);
    const channel = (value: number) => {
      const v = value / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ([r, g, b]: number[]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    const text = parse(getComputedStyle(element).color);
    let background = [255, 255, 255];
    for (let node: Element | null = element; node; node = node.parentElement) {
      const [r, g, b, a = 1] = parse(getComputedStyle(node).backgroundColor);
      if (a === 1) {
        background = [r, g, b];
        break;
      }
    }
    const [x, y] = [luminance(text), luminance(background)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  });
}

async function openSample(page: Page, language: Language) {
  await page.goto('/');
  await page.locator('.masthead select').selectOption(language);
  await page.getByRole('button', { name: copy[language].sample }).click();
  await expect(page.locator('.score-render-host svg').first()).toBeVisible();
  // Let hover and colour transitions settle before reading computed colours.
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
}

for (const language of ['en', 'zh-CN'] as const) {
  test(`desktop ${language}: transport, practice and score labels keep 4.5:1`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openSample(page, language);
    const names = copy[language];
    await ensureScoreOptions(page);
    await ensureRangeFields(page);
    await ensurePlaybackOptions(page);
    const samples = [
      '.tempo-control > div > span',
      '.tempo-menu-trigger',
      '.timeline-labels > span',
      '.score-options > summary',
      '.score-source',
      '.loop-range label',
      '.loop-range > span',
      '.transpose-row label',
      '.stepper small',
      '.part-button',
    ];
    for (const selector of samples) {
      expect(await ratioOf(page, selector), selector).toBeGreaterThanOrEqual(4.5);
    }

    // Pressed states keep their own colours and stay readable.
    await page.getByRole('button', { name: names.metronome }).first().click();
    await page.getByRole('button', { name: names.mute }).first().click();
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    expect(await ratioOf(page, '.metronome-button.selected')).toBeGreaterThanOrEqual(4.5);
    expect(await ratioOf(page, '.part-button.selected')).toBeGreaterThanOrEqual(4.5);
  });

  test(`narrow ${language}: the tools sheet labels keep 4.5:1 and focus stays visible`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openSample(page, language);
    for (const selector of ['.tempo-menu-trigger', '.tempo-control > div > span', '.timeline-labels > span']) {
      expect(await ratioOf(page, selector), selector).toBeGreaterThanOrEqual(4.5);
    }
    // The measure-number fields sit in the passage bar on the score, not in the sheet.
    await ensureRangeFields(page);
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    for (const selector of ['.loop-range label', '.loop-range > span']) {
      expect(await ratioOf(page, selector), selector).toBeGreaterThanOrEqual(4.5);
    }
    const names = copy[language];
    await page.getByRole('button', { name: names.tools, exact: true }).click();
    const sheet = page.getByRole('dialog', { name: names.tools });
    await expect(sheet).toBeVisible();
    await ensurePlaybackOptions(page);
    await page.waitForTimeout(400);
    for (const selector of ['.transpose-row label', '.part-button']) {
      expect(await ratioOf(page, selector), selector).toBeGreaterThanOrEqual(4.5);
    }
    // The global focus ring is unchanged by the colour tokens.
    const mute = sheet.locator('.part-button').first();
    await mute.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(mute).toBeFocused();
    expect(await mute.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
  });
}
