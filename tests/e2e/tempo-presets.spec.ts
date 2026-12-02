import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from './helpers/test';
import {
  createAuthoredScoreXml,
  ensureExportDetails,
  ensurePlaybackOptions,
  ensureReviewDetails,
} from './helpers/workspace';

async function importAtTempo(page: Page, bpm: number) {
  const title = `Tempo ${bpm} ${randomUUID()}`;
  const marking = `<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type></direction>`;
  const xml = createAuthoredScoreXml(title).replace('</attributes>', `</attributes>${marking}`);
  await page.getByLabel('Import score file').setInputFiles({
    name: `${title}.musicxml`,
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  return title;
}

async function midiBeatLength(page: Page) {
  await ensureExportDetails(page);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: /^MIDI/ }).click();
  const midi = await readFile(await (await pending).path());
  expect(midi.toString('ascii', 14, 18)).toBe('MTrk');
  const conductor = midi.subarray(22, 22 + midi.readUInt32BE(18));
  const marker = conductor.indexOf(Buffer.from([0xff, 0x51, 0x03]));
  expect(marker).toBeGreaterThanOrEqual(0);
  return conductor.readUIntBE(marker + 3, 3);
}

async function countInClicks(page: Page) {
  return page.evaluate(() => {
    const { events } = (window as unknown as { __scorecraftAudio: { events: { type: string; scheduledAt: number }[] } })
      .__scorecraftAudio;
    return events.filter((event) => event.type === 'square').map((event) => event.scheduledAt);
  });
}

for (const [written, slow] of [
  [24, 20],
  [300, 225],
]) {
  test(`the ${written} BPM score plays and saves at its written tempo`, async ({ page }) => {
    await page.addInitScript({ path: 'scripts/inspect-audio.mjs' });
    await page.goto('/');
    const title = await importAtTempo(page, written);
    const field = page.getByRole('spinbutton', { name: 'Tempo', exact: true });
    const slider = page.getByRole('slider', { name: 'Adjust tempo', exact: true });
    await expect(page.getByText(`Base tempo: ${written} BPM`, { exact: true })).toBeVisible();
    const initial = await field.inputValue();
    const slowPreset = page.getByRole('button', {
      name: written === 24 ? 'Set tempo to 20 BPM' : 'Slow to 75% of base tempo',
      exact: true,
    });
    await page.locator('.tempo-presets button').first().click();
    const slowed = await field.inputValue();
    const slowLabel = await page.locator('.tempo-presets button').first().innerText();
    await page.getByRole('button', { name: 'Restore base tempo', exact: true }).click();
    const restored = await field.inputValue();
    const midi = await midiBeatLength(page);
    expect({ initial, slowed, slowLabel, restored, midi }).toEqual({
      initial: String(written),
      slowed: String(slow),
      slowLabel: written === 24 ? '20 BPM' : '75%',
      restored: String(written),
      midi: Math.round(60_000_000 / written),
    });
    await expect(slowPreset).toBeVisible();
    await expect(slider).toHaveValue(String(written));
    await expect(slider).toHaveAttribute('min', '20');
    await expect(slider).toHaveAttribute('max', '400');

    await ensurePlaybackOptions(page);
    await page.getByRole('button', { name: 'One-measure count-in' }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(async () => (await countInClicks(page)).length).toBeGreaterThanOrEqual(3);
    const [, beat2, beat3] = await countInClicks(page);
    expect(beat3 - beat2).toBeCloseTo(60 / written, 4);
    await page.getByRole('button', { name: 'Stop and return to the beginning' }).click();

    const manual = written === 24 ? '25' : '350';
    await field.fill(manual);
    await field.press('Enter');
    await expect(slider).toHaveValue(manual);
    await expect
      .poll(async () => {
        const { documents } = await page.request.get('/api/library').then((r) => r.json());
        const doc = documents.find((item: { title: string; id: string }) => item.title === title);
        if (!doc) return null;
        const { session } = await page.request.get(`/api/library/${encodeURIComponent(doc.id)}`).then((r) => r.json());
        return session.tempo;
      })
      .toBe(Number(manual));
    await page.reload();
    await page.getByRole('button', { name: `Open score: ${title}`, exact: true }).click();
    await expect(field).toHaveValue(manual);
    await page.getByRole('button', { name: 'Restore base tempo', exact: true }).click();
    await expect(field).toHaveValue(String(written));
  });
}

test('fractional and out-of-range markings explain the tempo applied', async ({ page }) => {
  await page.goto('/');
  await importAtTempo(page, 89.25);
  const field = page.getByRole('spinbutton', { name: 'Tempo', exact: true });
  await expect(page.getByText('Base tempo: 89.25 BPM', { exact: true })).toBeVisible();
  await expect(field).toHaveValue('89');
  const roundedSlow = page.getByRole('button', { name: 'Set tempo to 67 BPM', exact: true });
  await expect(roundedSlow).toHaveText('67 BPM');
  await roundedSlow.click();
  await expect(field).toHaveValue('67');
  const roundedFull = page.getByRole('button', { name: 'Set tempo to 89 BPM', exact: true });
  await expect(roundedFull).toHaveText('89 BPM');
  await roundedFull.click();
  await expect(field).toHaveValue('89');

  await importAtTempo(page, 450);
  await expect(page.getByText('Base tempo: 400 BPM', { exact: true })).toBeVisible();
  await expect(field).toHaveValue('400');
  const review = await ensureReviewDetails(page);
  await expect(review.getByText(/first tempo marking is outside.*Using 400 BPM/)).toBeVisible();
});
