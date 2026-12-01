import { test, expect, type Page } from './helpers/test';
import path from 'node:path';
import { ensureSoundDetails } from './helpers/workspace';

type AudioEvent = { type: string; offline?: boolean };
const events = (page: Page) =>
  page.evaluate(() => ((window as any).__scorecraftAudio.events as AudioEvent[]).filter((e) => !e.offline));
const kinds = (list: AudioEvent[]) => ({
  sampled: list.filter((e) => e.type === 'sample').length,
  synth: list.filter((e) => e.type === 'sine' || e.type === 'triangle').length,
});

// Right hand keeps the default recorded piano; left hand becomes the synthetic pad,
// so recorded-sample events and oscillator events tell the two parts apart.
async function openWithDistinctSounds(page: Page) {
  await page.addInitScript({ path: path.resolve('scripts/inspect-audio.mjs') });
  await page.goto('/');
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.locator('.score-paper svg').first()).toBeVisible();
  await ensureSoundDetails(page);
  await page.getByRole('button', { name: /^Set instruments by part/ }).click();
  await page.getByLabel('Instrument for Piano · Left hand', { exact: true }).selectOption('synth-pad');
}
async function listen(page: Page, ms = 1800) {
  const before = (await events(page)).length;
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(ms);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  return kinds((await events(page)).slice(before));
}

test('Solo explains that it overrides saved mutes, locks Mute and restores the mix on exit and reopen', async ({
  page,
}) => {
  await openWithDistinctSounds(page);
  const mute = (part: string) => page.getByRole('button', { name: `Mute Piano · ${part}`, exact: true });
  const unmute = (part: string) => page.getByRole('button', { name: `Unmute Piano · ${part}`, exact: true });
  const solo = (part: string) => page.getByRole('button', { name: `Solo Piano · ${part}`, exact: true });
  const parts = page.locator('.parts-section');

  // Mute the recorded part first, then Solo that same part: Solo wins, as the player has always done.
  await mute('Right hand').click();
  await solo('Right hand').click();
  await expect(parts.locator('.solo-note')).toHaveText(
    'Only Piano · Right hand is audible. Mute buttons are paused; your mutes return when you leave Solo.',
  );
  await expect(parts).toContainText('Playing alone · your mute is paused');
  await expect(parts).toContainText('Silent during solo');
  await expect(unmute('Right hand')).toHaveAttribute('aria-disabled', 'true');
  await expect(unmute('Right hand')).toHaveAttribute('aria-pressed', 'true');
  const heard = await listen(page);
  expect(heard.sampled).toBeGreaterThan(0);
  expect(heard.synth).toBe(0);

  // Another part's Mute is visibly paused, ignored when pressed, and keyboard focus is not lost.
  await mute('Left hand').focus();
  await page.keyboard.press('Enter');
  await expect(mute('Left hand')).toHaveAttribute('aria-disabled', 'true');
  await expect(mute('Left hand')).toHaveAttribute('aria-pressed', 'false');
  await expect(mute('Left hand')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Leave solo', exact: true })).toBeEnabled();
  await expect(solo('Left hand')).toBeEnabled();

  // Reopening the saved score keeps Solo and the stored mute together.
  await page.reload();
  await page.locator('.saved-document-list li button').first().click();
  await expect(parts.locator('.solo-note')).toBeVisible();
  await expect(unmute('Right hand')).toHaveAttribute('aria-disabled', 'true');

  // Leaving Solo returns to the stored mute: the recorded part stays silent, only the pad sounds.
  await page.getByRole('button', { name: 'Leave solo', exact: true }).click();
  await expect(parts.locator('.solo-note')).toHaveCount(0);
  await expect(unmute('Right hand')).not.toHaveAttribute('aria-disabled', 'true');
  await expect(unmute('Right hand')).toHaveAttribute('aria-pressed', 'true');
  await expect(parts).not.toContainText('Silent during solo');
  await expect(page.getByRole('button', { name: 'All parts', exact: true })).toBeEnabled();
  const resumed = await listen(page);
  expect(resumed.synth).toBeGreaterThan(0);
  expect(resumed.sampled).toBe(0);
});

test.describe('Simplified Chinese', () => {
  test('describes Solo in Chinese and keeps stored mutes after leaving it', async ({ page }) => {
    await openWithDistinctSounds(page);
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    const parts = page.locator('.parts-section');
    await page.getByRole('button', { name: '静音 Piano · 左手', exact: true }).click();
    await page.getByRole('button', { name: '独奏 Piano · 左手', exact: true }).click();
    await expect(parts.locator('.solo-note')).toHaveText(
      '现在只听 Piano · 左手。静音按钮暂时停用，退出独奏后已设置的静音会恢复。',
    );
    await expect(parts).toContainText('单独播放 · 静音已暂停');
    await expect(parts).toContainText('独奏期间无声');
    await expect(page.getByRole('button', { name: '取消静音 Piano · 左手', exact: true })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await page.getByRole('button', { name: '退出独奏', exact: true }).click();
    await expect(parts.locator('.solo-note')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '取消静音 Piano · 左手', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('button', { name: '全部声部', exact: true })).toBeEnabled();
  });
});
