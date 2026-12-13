import { test, expect } from './helpers/test';
import { ensureRangeFields } from './helpers/workspace';

test('keyboard and slider seeks pause outside an armed loop without leaving it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.getByText('Saved to local library', { exact: true })).toBeVisible();
  await ensureRangeFields(page);

  const play = page.getByRole('button', { name: 'Play', exact: true });
  const pause = page.getByRole('button', { name: 'Pause', exact: true });
  // Typing the range turns the loop on; the passage bar reports it.
  const loop = page.locator('.passage-status');
  const slider = page.getByRole('slider', { name: 'Playback position' });
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('30');
  await page.getByRole('spinbutton', { name: 'Loop end measure' }).fill('4');
  await page.getByRole('spinbutton', { name: 'Loop start measure' }).fill('3');
  await expect(loop).toHaveText('Loop: measures 3–4');
  await expect(slider).toHaveValue('8');

  async function jump(key: 'ArrowLeft' | 'ArrowRight') {
    await page.getByRole('main').focus();
    await page.keyboard.press(key);
  }

  async function playFromLoopStart() {
    await play.click();
    await expect(pause).toBeVisible();
    const beat = Number(await slider.inputValue());
    expect(beat).toBeGreaterThanOrEqual(8);
    expect(beat).toBeLessThan(9);
  }

  await playFromLoopStart();
  await jump('ArrowLeft');
  await expect(play).toBeVisible();
  await expect(slider).toHaveValue('4');
  await expect(loop).toHaveText('Loop: measures 3–4');

  await playFromLoopStart();
  await jump('ArrowRight');
  await expect(pause).toBeVisible();
  expect(Number(await slider.inputValue())).toBeGreaterThanOrEqual(12);
  expect(Number(await slider.inputValue())).toBeLessThan(13);
  await jump('ArrowRight');
  await expect(play).toBeVisible();
  await expect(slider).toHaveValue('16');
  await expect(loop).toHaveText('Loop: measures 3–4');

  await playFromLoopStart();
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const max = Number(await slider.getAttribute('max'));
  const x = (beat: number) => box.x + (box.width * beat) / max;
  const y = box.y + box.height / 2;
  await page.mouse.move(x(Number(await slider.inputValue())), y);
  await page.mouse.down();
  await page.mouse.move(x(20), y, { steps: 10 });
  await page.mouse.up();
  await expect(play).toBeVisible();
  const draggedBeat = Number(await slider.inputValue());
  expect(draggedBeat).toBeGreaterThan(19);
  expect(draggedBeat).toBeLessThan(21);

  await slider.focus();
  await page.keyboard.press('Home');
  await expect(slider).toHaveValue('0');
  await page.keyboard.press('End');
  await expect(slider).toHaveValue('32');
  await expect(play).toBeVisible();
  await playFromLoopStart();
  await page.getByRole('button', { name: 'Stop and return to the beginning' }).click();
  await expect(play).toBeVisible();
  await expect(slider).toHaveValue('0');
  await expect(loop).toHaveText('Loop: measures 3–4');
});
