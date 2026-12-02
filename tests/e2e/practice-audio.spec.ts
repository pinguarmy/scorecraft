import { test, expect } from './helpers/test';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ensureMeasureControls, ensurePlaybackOptions } from './helpers/workspace';

// Verify effects in real browser audio/cursor rather than redoing scheduler unit mocks.
test('solo, silence, metronome and loop boundaries affect real playback', async ({ page }) => {
  await page.addInitScript({ path: path.resolve('scripts/inspect-audio.mjs') });
  await page.goto('/');
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.locator('.score-heading h2')).toContainText('First Light');
  await page.getByRole('button', { name: 'Mute Piano · Right hand', exact: true }).click();
  await page.getByRole('button', { name: 'Mute Piano · Left hand', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => Number(await page.locator('#score-position').inputValue())).toBeGreaterThan(0.2);
  const silentRms = await page.evaluate(() => (window as any).__scorecraftAudioRms());
  expect(silentRms).toBeLessThan(0.00001);
  await ensurePlaybackOptions(page);
  const metronome = page.getByRole('button', { name: /Metronome/ });
  await metronome.click();
  await expect
    .poll(async () => page.evaluate(() => (window as any).__scorecraftAudioRms()), {
      timeout: 5000,
      intervals: [50, 50, 100],
    })
    .toBeGreaterThan(0.0001);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await metronome.click();
  await page.getByRole('button', { name: 'Solo Piano · Right hand', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Solo Piano · Right hand', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Stop and return to the beginning' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => page.evaluate(() => (window as any).__scorecraftAudioRms())).toBeGreaterThan(0.001);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('240');
  await ensureMeasureControls(page);
  await page.getByRole('spinbutton', { name: 'Loop start measure' }).fill('2');
  await page.getByRole('spinbutton', { name: 'Loop end measure' }).fill('2');
  await page.getByRole('button', { name: 'Loop these measures' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const positions: number[] = [];
  let wraps = 0;
  await expect
    .poll(
      async () => {
        const value = Number(await page.locator('#score-position').inputValue());
        if (positions.length && value + 1 < positions.at(-1)!) wraps++;
        positions.push(value);
        return wraps;
      },
      { timeout: 6000, intervals: [100, 100, 100] },
    )
    .toBeGreaterThanOrEqual(2);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  expect(positions.every((value) => value >= 4 && value < 8.2)).toBeTruthy();
  await writeFile(
    'evidence/practice-audio-summary.json',
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        silentRms,
        metronomeProducesDigitalOutput: true,
        soloProducesDigitalOutput: true,
        loop: { startBeat: 4, endBeat: 8, wraps, observedPositions: positions },
      },
      null,
      2,
    ),
  );
});
