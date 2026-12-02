import { test, expect } from './helpers/test';
import type { Page } from './helpers/test';
import { createAuthoredScoreXml } from './helpers/workspace';

async function openSample(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.getByText('Saved to local library', { exact: true })).toBeVisible();
  await expect(page.locator('.score-paper svg').first()).toBeVisible();
}

/**
 * Tap inside a measure. The playhead is a real score position, so walk it there with the transport's own
 * previous/next buttons (visible on desktop and phone), read where the cursor is drawn, and tap just right of it.
 */
async function tapMeasure(page: Page, measure: number) {
  const host = page.locator('.score-render-host');
  const current = async () => Number((await host.getAttribute('data-source-measure')) ?? '1');
  for (let guard = 0; guard < 12 && (await current()) !== measure; guard++) {
    const direction = (await current()) < measure ? 'Next measure' : 'Previous measure';
    await page.getByRole('button', { name: direction, exact: true }).click();
    await page.waitForTimeout(80);
  }
  await expect(host).toHaveAttribute('data-source-measure', String(measure));
  const cursor = host.locator('img[id^="cursorImg"]').first();
  await cursor.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await cursor.boundingBox())!;
  await page.mouse.click(box.x + 22, box.y + box.height / 2);
}

const loopStart = (page: Page) => page.getByRole('spinbutton', { name: 'Loop start measure' });
const loopEnd = (page: Page) => page.getByRole('spinbutton', { name: 'Loop end measure' });

test('two taps on the score choose a passage, keep tempo and mutes, and playback loops it', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Mute Piano · Left hand' }).click();
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('52');
  const tempoBefore = await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).inputValue();

  // Starting playback and then choosing a passage pauses first.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Select passage' }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(page.getByText('Tap the first measure of your passage.')).toBeVisible();

  await tapMeasure(page, 5);
  await expect(page.getByText(/Starts at measure 5/)).toBeVisible();
  await expect(page.locator('.passage-box.pending')).toHaveCount(1);
  // Nothing is committed after the first tap.
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'false');

  await tapMeasure(page, 6);
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'true');
  await expect(loopStart(page)).toHaveValue('5');
  await expect(loopEnd(page)).toHaveValue('6');
  await expect(page.getByRole('button', { name: 'Select passage' })).toBeVisible();
  await expect(page.locator('.passage-box.loop')).not.toHaveCount(0);
  await expect(page.locator('.passage-status')).toHaveText('Loop: measures 5–6');
  await expect(page.getByRole('spinbutton', { name: 'Tempo', exact: true })).toHaveValue(tempoBefore);
  await expect(page.getByRole('button', { name: 'Mute Piano · Left hand' })).toHaveAttribute('aria-pressed', 'true');

  // Real playback stays between measures 5 and 6.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const slider = page.getByRole('slider', { name: 'Playback position' });
  const seen: number[] = [];
  for (let i = 0; i < 24; i++) {
    seen.push(Number(await slider.inputValue()));
    await page.waitForTimeout(250);
  }
  expect(Math.min(...seen)).toBeGreaterThanOrEqual(16 - 0.01);
  expect(Math.max(...seen)).toBeLessThan(24);
  await expect(page.locator('.passage-status')).toHaveText('Loop: measures 5–6');
  await page.getByRole('button', { name: 'End loop', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.passage-status')).toHaveText('Pick the measures to repeat.');
});

test('a reversed pair, a single measure and a second range replace each other', async ({ page }) => {
  await openSample(page);
  const select = page.getByRole('button', { name: 'Select passage' });
  await select.click();
  await tapMeasure(page, 6);
  await tapMeasure(page, 3);
  await expect(loopStart(page)).toHaveValue('3');
  await expect(loopEnd(page)).toHaveValue('6');

  await select.click();
  await tapMeasure(page, 2);
  await tapMeasure(page, 2);
  await expect(loopStart(page)).toHaveValue('2');
  await expect(loopEnd(page)).toHaveValue('2');
  await expect(page.locator('.passage-box.loop')).toHaveCount(1);
  await expect(page.locator('.passage-status')).toHaveText('Loop: measure 2');
});

test('cancelling keeps the earlier range, and Escape cancels too', async ({ page }) => {
  await openSample(page);
  const select = page.getByRole('button', { name: 'Select passage' });
  await select.click();
  await tapMeasure(page, 4);
  await tapMeasure(page, 5);
  await expect(loopStart(page)).toHaveValue('4');

  await select.click();
  await tapMeasure(page, 7);
  await page.getByRole('button', { name: 'Cancel selection' }).click();
  await expect(loopStart(page)).toHaveValue('4');
  await expect(loopEnd(page)).toHaveValue('5');
  await expect(page.locator('.passage-box.pending')).toHaveCount(0);

  await select.click();
  await tapMeasure(page, 7);
  await page.keyboard.press('Escape');
  await expect(select).toBeVisible();
  await expect(loopEnd(page)).toHaveValue('5');
});

test('an ordinary tap on the score still seeks, and the numeric fields remain the keyboard route', async ({ page }) => {
  await openSample(page);
  await tapMeasure(page, 5);
  await expect(page.getByText('Measure 05 / 08')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'false');
  await loopStart(page).fill('2');
  await loopEnd(page).fill('3');
  await page.getByRole('button', { name: 'Loop these measures' }).click();
  await expect(page.getByText('Loop measures 2 to 3')).toBeVisible();
});

test('a pending selection is dropped when another score opens', async ({ page }) => {
  await openSample(page);
  await page.getByRole('button', { name: 'Select passage' }).click();
  await tapMeasure(page, 3);
  await expect(page.getByText(/Starts at measure 3/)).toBeVisible();
  await page.getByRole('button', { name: /Try the repeat practice sample/ }).click();
  await expect(page.getByRole('button', { name: 'Select passage' })).toBeVisible();
  await expect(page.locator('.passage-box.pending')).toHaveCount(0);
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test('select, loop and leave the loop without opening the practice sheet', async ({ page }) => {
    await openSample(page);
    await page.getByRole('button', { name: 'Select passage' }).click();
    await tapMeasure(page, 5);
    await tapMeasure(page, 6);
    await expect(page.locator('.passage-box.loop')).not.toHaveCount(0);
    await expect(page.locator('.inspector-settings[role="dialog"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await expect(page.locator('.passage-status')).toHaveText('Loop: measures 5–6');
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    await expect(page.locator('.passage-status')).toHaveText('循环：第 5–6 小节');
    await page.getByRole('combobox', { name: '语言' }).selectOption('en');
    await page.getByRole('button', { name: 'End loop', exact: true }).click();
    await expect(page.getByRole('button', { name: 'End loop', exact: true })).toHaveCount(0);
  });
});

test('in horizontal page mode a passage can start on one page and end on the next, and plays across the turn', async ({
  page,
}) => {
  const measures = Array.from(
    { length: 80 },
    (_, index) =>
      `<measure number="${index + 1}">${index === 0 ? '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>' : ''}${Array.from({ length: 4 }, () => '<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>').join('')}</measure>`,
  ).join('');
  const xml = `<?xml version="1.0"?><score-partwise><part-list><score-part id="P"><part-name>Paged passage</part-name></score-part></part-list><part id="P">${measures}</part></score-partwise>`;
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles({
    name: `paged-passage-${Date.now()}.musicxml`,
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-render-host svg').first()).toBeVisible();
  await page.getByLabel('Follow mode', { exact: true }).selectOption('page');
  await expect.poll(() => page.locator('.score-render-host [data-score-page]').count()).toBeGreaterThan(1);

  const host = page.locator('.score-render-host');
  const position = page.getByLabel('Playback position', { exact: true });
  const cursorPage = () =>
    page
      .locator('.score-render-host img[id^="cursorImg"]')
      .evaluate((el) => Number(el.parentElement?.dataset.scorePage));
  // The first measure drawn on page 2.
  let firstOnPageTwo = 0;
  for (let measure = 2; measure <= 80 && !firstOnPageTwo; measure++) {
    await position.fill(String((measure - 1) * 4));
    await expect(host).toHaveAttribute('data-source-measure', String(measure));
    if ((await cursorPage()) > 1) firstOnPageTwo = measure;
  }
  expect(firstOnPageTwo).toBeGreaterThan(2);
  const lastOnPageOne = firstOnPageTwo - 1;

  async function tapInPageMode(measure: number) {
    await position.fill(String((measure - 1) * 4));
    await expect(host).toHaveAttribute('data-source-measure', String(measure));
    const cursor = host.locator('img[id^="cursorImg"]').first();
    await expect.poll(async () => (await cursor.boundingBox())?.x ?? -1).toBeGreaterThan(0);
    await cursor.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
    await page.waitForTimeout(400);
    const box = (await cursor.boundingBox())!;
    await page.mouse.click(box.x + 14, box.y + box.height / 2);
  }

  await page.getByRole('button', { name: 'Select passage' }).click();
  await tapInPageMode(lastOnPageOne);
  await expect(page.getByText(new RegExp(`Starts at measure ${lastOnPageOne}\\b`))).toBeVisible();
  await tapInPageMode(firstOnPageTwo);
  await expect(loopStart(page)).toHaveValue(String(lastOnPageOne));
  await expect(loopEnd(page)).toHaveValue(String(firstOnPageTwo));
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'true');
  // The chosen range is drawn on both pages, and the visible page shows its own part of it.
  await expect.poll(() => page.locator('.passage-box.loop').count()).toBeGreaterThanOrEqual(2);
  const visible = await page.locator('.passage-box.loop').evaluateAll((boxes) => {
    const frame = document.querySelector('.score-render-host')!.getBoundingClientRect();
    return boxes.filter((box) => {
      const r = box.getBoundingClientRect();
      return r.left >= frame.left - 1 && r.right <= frame.right + 1;
    }).length;
  });
  expect(visible).toBeGreaterThanOrEqual(1);

  // Real playback loops across the page turn.
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('240');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const seen = new Set<number>();
  const pages = new Set<number>();
  for (let i = 0; i < 30; i++) {
    seen.add(Number(await host.getAttribute('data-source-measure')));
    pages.add(await cursorPage());
    await page.waitForTimeout(150);
  }
  expect([...seen].every((measure) => measure === lastOnPageOne || measure === firstOnPageTwo)).toBe(true);
  expect(seen.size).toBe(2);
  expect(pages.size).toBe(2);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
});

test('a passage chosen on the score is what the resume card offers next time, and resuming keeps it without playing', async ({
  context,
}) => {
  const stamp = Date.now();
  const xml = createAuthoredScoreXml(`Resume select ${stamp}`, { measures: 16 });
  let page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles({
    name: `resume-select-${stamp}.musicxml`,
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-render-host svg').first()).toBeVisible();
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('60');
  await page.getByRole('button', { name: 'Select passage' }).click();
  await tapMeasure(page, 5);
  await tapMeasure(page, 6);
  await expect(page.locator('.passage-status')).toHaveText('Loop: measures 5–6');
  await expect
    .poll(async () => {
      const { documents } = await page.request.get('/api/library').then((response) => response.json());
      return documents.find((item: { source: string }) => item.source === `resume-select-${stamp}.musicxml`)
        ?.practicePreview;
    })
    .toEqual({ tempo: 60, loop: { start: 5, end: 6 } });
  await expect(page.locator('.library-save-status')).toHaveText('Saved to local library');
  await page.close();

  page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('.resume-practice')).toContainText('Saved practice · 60 BPM · loop measures 5–6');
  await page.getByRole('button', { name: 'Resume practice', exact: true }).click();
  // Resume restores the saved playhead (the last measure tapped), still inside the loop, and does not play.
  await expect(page.locator('.score-render-host')).toHaveAttribute('data-source-measure', '6');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(page.locator('.passage-status')).toHaveText('Loop: measures 5–6');
  await expect(page.locator('.passage-box.loop')).not.toHaveCount(0);
  await expect(page.getByRole('spinbutton', { name: 'Tempo', exact: true })).toHaveValue('60');
  // Leaving the loop from the compact dock does not need the practice sheet.
  await page.getByRole('button', { name: 'End loop', exact: true }).click();
  await expect(page.locator('.passage-status')).toHaveText('Pick the measures to repeat.');
  await expect(page.locator('.inspector-settings[role="dialog"]')).toHaveCount(0);
});
