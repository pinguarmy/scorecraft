import { test, expect, type Page } from './helpers/test';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  ensureMeasureControls,
  ensurePlaybackOptions,
  ensureSampleScores,
  ensureScoreOptions,
  openTempoPresets,
} from './helpers/workspace';
const out = 'evidence/v0.6.2';
async function demo(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.locator('.score-heading h2')).toContainText('First Light');
  await expect(page.locator('.score-paper svg').first()).toBeVisible();
  await expect(page.locator('.job-status')).toHaveCount(0);
}
test.beforeAll(async () => {
  await mkdir(out, { recursive: true });
});

test('active listening and loop settings stay visible with a safe silence recovery', async ({ page }) => {
  await demo(page);
  const solo = page.getByRole('button', { name: 'Solo Piano · Right hand', exact: true });
  await solo.click();
  await expect(page.locator('.practice-state')).toContainText('Solo');
  await expect(page.locator('.practice-state')).toContainText('Right hand');
  await page.getByRole('button', { name: /Practice 4 measures from here/ }).click();
  await ensureMeasureControls(page);
  await expect(page.getByLabel('Loop start measure', { exact: true })).toHaveValue('1');
  await expect(page.getByLabel('Loop end measure', { exact: true })).toHaveValue('4');
  await expect(page.locator('.practice-state')).toContainText(/1.*4/);
  await page.getByRole('button', { name: 'End loop', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Loop these measures', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.getByRole('button', { name: 'Leave solo', exact: true }).click();
  for (const part of ['Right hand', 'Left hand'])
    await page.getByRole('button', { name: `Mute Piano · ${part}`, exact: true }).click();
  await expect(page.locator('.practice-state')).toContainText(/All parts are muted/);
  const exports = page.locator('details.export-settings');
  await exports.locator('summary').click();
  await expect(exports).toContainText('MIDI and WAV will contain no notes. MusicXML still includes the whole score.');
  await expect(exports.getByRole('button', { name: /^MusicXML/ })).toBeEnabled();
  await exports.getByRole('button', { name: 'Unmute all parts', exact: true }).click();
  await expect(exports).not.toContainText('will contain no notes');
  await expect(page.getByRole('button', { name: 'Unmute Piano · Right hand', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Unmute Piano · Left hand', exact: true })).toHaveCount(0);
  await page.screenshot({ path: `${out}/desktop.png`, fullPage: false });
});

test('precise jump and relative speed controls preserve source position and listening choice', async ({ page }) => {
  await page.addInitScript({ path: 'scripts/inspect-audio.mjs' });
  await demo(page);
  await page.getByRole('button', { name: 'Solo Piano · Left hand', exact: true }).click();
  await ensureMeasureControls(page);
  await page.getByLabel('Jump to measure', { exact: true }).fill('6');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(page.locator('.score-render-host')).toHaveAttribute('data-source-measure', '6');
  const position = await page.getByLabel('Playback position', { exact: true }).inputValue();
  await openTempoPresets(page);
  await page.getByRole('button', { name: 'Slow to 75% of base tempo', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Tempo', exact: true })).toHaveValue('66');
  await openTempoPresets(page);
  await page.getByRole('button', { name: 'Restore base tempo', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Tempo', exact: true })).toHaveValue('88');
  await expect(page.getByLabel('Playback position', { exact: true })).toHaveValue(position);
  await expect(page.getByRole('button', { name: 'Solo Piano · Left hand', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByLabel('Jump to measure', { exact: true }).fill('99');
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  await expect(page.getByLabel('Playback position', { exact: true })).toHaveValue(position);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as any).__scorecraftAudioRms())).toBeGreaterThan(0.0001);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
});

test('view preferences survive reopening without automatic playback and remain per document', async ({ page }) => {
  await demo(page);
  await ensureScoreOptions(page);
  await page.getByLabel('Follow mode', { exact: true }).selectOption('page');
  await page.getByRole('button', { name: 'Auto-follow score', exact: true }).click();
  await page.reload();
  await page
    .getByRole('button', { name: /^Open score: First Light/ })
    .first()
    .click();
  await ensureScoreOptions(page);
  await expect(page.getByLabel('Follow mode', { exact: true })).toHaveValue('page');
  await expect(page.getByRole('button', { name: 'Auto-follow score', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await ensureSampleScores(page);
  await page.getByRole('button', { name: /Try the repeat practice sample/ }).click();
  await expect(page.locator('.score-heading h2')).not.toContainText('First Light');
  await ensureScoreOptions(page);
  await expect(page.getByLabel('Follow mode', { exact: true })).toHaveValue('scroll');
  await expect(page.getByRole('button', { name: 'Auto-follow score', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('manual segment entry accepts a later start first and keeps changed values visible', async ({ page }) => {
  await demo(page);
  await ensureMeasureControls(page);
  await page.getByLabel('Loop start measure', { exact: true }).fill('5');
  await expect(page.getByLabel('Loop start measure', { exact: true })).toHaveValue('5');
  await expect(page.getByLabel('Loop end measure', { exact: true })).toHaveValue('5');
  await page.getByLabel('Loop end measure', { exact: true }).fill('8');
  await page.getByRole('button', { name: 'Loop these measures', exact: true }).click();
  await expect(page.locator('.practice-state')).toContainText(/5.*8/);
  await expect(page.locator('.practice-state')).toContainText('Loop measures');
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'Raise by one semitone', exact: true }).click();
  await expect(page.locator('.practice-state')).toContainText('+1');
});

test('score warnings are discoverable before the paper instead of after a long score', async ({ page }) => {
  await page.goto('/');
  const xml =
    '<score-partwise><part-list><score-part id="P"><part-name>Warning check</part-name></score-part></part-list><part id="P"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><notations><fermata/></notations></note></measure></part></score-partwise>';
  await page
    .getByLabel('Import score file')
    .setInputFiles({ name: 'original-warning-check.musicxml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.locator('.score-heading h2')).toContainText('Untitled');
  await expect(page.locator('.score-paper svg').first()).toBeVisible();
  const notice = page.locator('.review-notice');
  await expect(notice).toHaveCount(1);
  expect(
    await notice.evaluate((el) =>
      Boolean(el.compareDocumentPosition(document.querySelector('.score-paper')!) & Node.DOCUMENT_POSITION_FOLLOWING),
    ),
  ).toBe(true);
  await expect(notice).toContainText(/Review and original/);
  await notice.getByRole('button', { name: /Review and original/ }).click();
  await expect(page.locator('details.review-settings')).toHaveAttribute('open', '');
  await expect(page.locator('details.review-settings')).toContainText(/tempo|fermata/i);
});

test('phone opens at the score, retains the single dock and can return to the library', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await demo(page);
  await expect(page.locator('.score-heading h2')).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeInViewport();
  await expect(page.locator('section.transport')).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
    .toBe(true);
  await page.screenshot({ path: `${out}/mobile.png`, fullPage: false });
  const library = page.getByRole('button', { name: 'My scores and import', exact: true });
  await expect(library).toHaveAttribute('aria-expanded', 'false');
  await library.press('Enter');
  await expect(library).toBeFocused();
  await expect(library).toHaveAttribute('aria-expanded', 'true');
  const importButton = page.getByRole('button', { name: 'Import score', exact: true });
  await page.keyboard.press('Tab');
  await expect(importButton).toBeFocused();
  // Check the final position, not a frame where the button is sliding through the viewport.
  await page.locator('.library-content').evaluate(async (panel) => {
    await Promise.allSettled(panel.getAnimations().map((animation) => animation.finished));
  });
  await expect(importButton).toBeInViewport({ ratio: 1 });
  await writeFile(
    `${out}/ux-summary.json`,
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        phoneWidth: 390,
        singlePlaybackDock: true,
        scoreFirstAfterImport: true,
        returnToLibrary: true,
        noHorizontalOverflow: true,
      },
      null,
      2,
    ),
  );
});

test('tablet score action expands the library and focuses Import', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await demo(page);
  await page.getByRole('button', { name: 'Library and import', exact: true }).press('Enter');
  const importButton = page.getByRole('button', { name: 'Import score', exact: true });
  await expect(importButton).toBeFocused();
  await expect(importButton).toBeInViewport({ ratio: 1 });
});
