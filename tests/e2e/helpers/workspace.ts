import { expect, type Page, type Locator } from '@playwright/test';

/**
 * Strict workspace UI helpers targeting the 2026-11-03 restructuring.
 * All functions assert expected visibility directly without silent skips or legacy fallbacks.
 */

/**
 * Opens the sound settings.
 */
export async function ensureSoundDetails(page: Page): Promise<Locator> {
  const details = page.locator('details.sound-settings');
  await expect(details).toBeVisible();
  const isOpen = await details.evaluate((el: HTMLElement) => el.hasAttribute('open'));
  if (!isOpen) {
    await details.locator('> summary').click();
  }
  await expect(details).toHaveAttribute('open', '');
  return details;
}

/**
 * Opens the score review settings.
 */
export async function ensureReviewDetails(page: Page): Promise<Locator> {
  const details = page.locator('details.review-settings');
  await expect(details).toBeVisible();
  const isOpen = await details.evaluate((el: HTMLElement) => el.hasAttribute('open'));
  if (!isOpen) {
    await details.locator('> summary').click();
  }
  await expect(details).toHaveAttribute('open', '');
  return details;
}

/**
 * Opens the score and audio export settings.
 */
export async function ensureExportDetails(page: Page): Promise<Locator> {
  const details = page.locator('details.export-settings');
  await expect(details).toBeVisible();
  const isOpen = await details.evaluate((el: HTMLElement) => el.hasAttribute('open'));
  if (!isOpen) {
    await details.locator('> summary').click();
  }
  await expect(details).toHaveAttribute('open', '');
  return details;
}

/**
 * Opens score review and checks that the note selector is visible.
 */
export async function ensureNoteCorrection(page: Page): Promise<void> {
  await ensureReviewDetails(page);
  const noteSelect = page.locator('#note-select');
  await expect(noteSelect).toBeVisible();
}

/**
 * Opens the mobile sheet with one of its two dock buttons.
 */
export async function openMobileSheet(page: Page, action: 'Current practice' | 'Tools'): Promise<Locator> {
  const button = page.getByRole('button', { name: action, exact: true });
  await expect(button).toBeVisible();
  await button.click();
  const dialog = page.locator('.inspector-settings[role="dialog"]');
  await expect(dialog).toBeVisible();
  return dialog;
}

/**
 * Closes the mobile sheet using its close button or the Escape key.
 */
export async function closeMobileSheet(page: Page, viaEscape = false): Promise<void> {
  if (viaEscape) {
    await page.keyboard.press('Escape');
  } else {
    const closeBtn = page.getByRole('button', { name: 'Close practice tools', exact: true });
    await expect(closeBtn).toBeVisible();
    await closeBtn.click();
  }
  const dialog = page.locator('.inspector-settings[role="dialog"]');
  await expect(dialog).toBeHidden();
}

/**
 * Generates an authored unique MusicXML fixture with a given title.
 * Used to avoid polluting shared test servers or collisions with previous runs.
 */
export function createAuthoredScoreXml(
  title: string,
  options: {
    measures?: number;
    composer?: string;
    largePadding?: boolean;
    parts?: { id: string; name: string }[];
  } = {},
): string {
  const composer = options.composer ?? 'ScoreCraft Authored Test';
  const padding = options.largePadding ? `<!--${'Authored large spacing padding '.repeat(20000)}-->` : '';
  const parts = options.parts ?? [{ id: 'P1', name: 'Piano' }];

  const partListXml = parts
    .map((p) => `<score-part id="${p.id}"><part-name>${p.name}</part-name></score-part>`)
    .join('');
  const measureCount = options.measures ?? 4;

  const measuresXml = Array.from({ length: measureCount }, (_, i) => {
    const measureNum = i + 1;
    const isFirst = measureNum === 1;
    const attributes = isFirst
      ? `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
      : '';
    return `<measure number="${measureNum}">
      ${attributes}
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <voice>1</voice>
        <type>whole</type>
      </note>
    </measure>`;
  }).join('');

  const partsXml = parts.map((p) => `<part id="${p.id}">${measuresXml}</part>`).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work>
    <work-title>${title}</work-title>
  </work>
  <identification>
    <creator type="composer">${composer}</creator>
  </identification>
  ${padding}
  <part-list>
    ${partListXml}
  </part-list>
  ${partsXml}
</score-partwise>`;
}
