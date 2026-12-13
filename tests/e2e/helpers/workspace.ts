import { expect, type Page, type Locator } from '@playwright/test';

async function openDisclosure(details: Locator): Promise<Locator> {
  const summary = details.locator('> summary');
  await expect(summary).toBeVisible();
  if ((await details.getAttribute('open')) === null) await summary.click();
  await expect(details).toHaveAttribute('open', '');
  return details;
}

export async function ensureScoreOptions(page: Page): Promise<Locator> {
  return openDisclosure(page.locator('details.score-options'));
}

export async function ensureSampleScores(page: Page): Promise<Locator> {
  return openDisclosure(page.locator('details.sample-scores'));
}

/** Opens the measure-number fields in the passage bar above the score. Committing a number loops the range. */
export async function ensureRangeFields(page: Page): Promise<Locator> {
  const toggle = page.locator('.passage-bar button[aria-controls]');
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const range = page.locator('.passage-range');
  await expect(range).toBeVisible();
  return range;
}

/**
 * Tap a bar the way a musician does: on the engraved music. OSMD draws each measure and staff as a
 * `g.vf-measure` with the id `osmd-m<measure index>-<staff index>`. Click the first notehead inside it
 * (or the measure itself when it holds no notes). Playwright waits for the element to stop moving and
 * resolves its position at the moment of the click, so a late reflow cannot turn a tap on bar 3 into bar 4.
 */
export async function tapMeasure(page: Page, measure: number): Promise<void> {
  const bar = page.locator(`.score-render-host g.vf-measure[id^="osmd-m${measure - 1}-"]`).first();
  await expect(bar).toBeAttached();
  const heads = bar.locator('.vf-notehead');
  await ((await heads.count()) ? heads.first() : bar).click();
}

export async function ensurePlaybackOptions(page: Page): Promise<Locator> {
  return openDisclosure(page.locator('details.options-group'));
}

export async function openTempoPresets(page: Page, name = 'Tempo presets'): Promise<Locator> {
  const transport = page.locator('section.transport');
  await transport.getByRole('button', { name, exact: true }).click();
  return transport;
}

/**
 * Opens the sound settings.
 */
export async function ensureSoundDetails(page: Page): Promise<Locator> {
  return openDisclosure(page.locator('details.sound-settings'));
}

/**
 * Opens the score review settings.
 */
export async function ensureReviewDetails(page: Page): Promise<Locator> {
  return openDisclosure(page.locator('details.review-settings'));
}

/**
 * Opens the score and audio export settings.
 */
export async function ensureExportDetails(page: Page): Promise<Locator> {
  return openDisclosure(page.locator('details.export-settings'));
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
 * Opens the mobile sheet using the dock launcher.
 */
export async function openMobileSheet(page: Page): Promise<Locator> {
  const button = page.getByRole('button', { name: 'Practice and tools', exact: true });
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
    parts?: { id: string; name: string }[];
  } = {},
): string {
  const composer = options.composer ?? 'ScoreCraft Authored Test';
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
  <part-list>
    ${partListXml}
  </part-list>
  ${partsXml}
</score-partwise>`;
}
