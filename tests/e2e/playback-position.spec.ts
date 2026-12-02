import { randomUUID } from 'node:crypto';
import { expect, test } from './helpers/test';

test('the focused playback slider exposes its measure in the sample and distinguishes the end', async ({ page }) => {
  await page.goto('/');
  const slider = page.getByRole('slider', { name: 'Playback position' });
  await expect(slider).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Import score', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'My scores', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await page.getByRole('button', { name: 'Next measure', exact: true }).click();
  await page.getByRole('button', { name: 'Stop and return to the beginning' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(slider).toBeFocused();

  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveValue('3.95');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Measure 1 of 8');
  await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveValue('4');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Measure 2 of 8');
  await page.keyboard.press('End');
  await expect(slider).toHaveValue('32');
  await expect(slider).toHaveAttribute('aria-valuetext', 'End of score');
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Measure 8 of 8');
  await page.keyboard.press('Home');
  await expect(slider).toHaveAttribute('aria-valuetext', 'Measure 1 of 8');
  await expect(slider).toBeFocused();
});

for (const controls of ['buttons', 'shortcuts'] as const) {
  test(`${controls} move forward to the end and back to the last measure`, async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /Try a sample score/ }).click();
    const slider = page.getByRole('slider', { name: 'Playback position' });
    await slider.press('End');
    await slider.press('ArrowLeft');
    await expect(slider).toHaveValue('31.95');
    const next = page.getByRole('button', { name: 'Next measure', exact: true });
    if (controls === 'buttons') await next.click();
    else {
      await page.locator('.score-heading h2').click();
      await page.keyboard.press('ArrowRight');
    }
    await expect(slider).toHaveValue('32');
    await expect(next).toBeDisabled();
    if (controls === 'buttons') await page.getByRole('button', { name: 'Previous measure', exact: true }).click();
    else {
      await page.keyboard.press('ArrowRight');
      await expect(slider).toHaveValue('32');
      await page.keyboard.press('ArrowLeft');
    }
    await expect(slider).toHaveValue('28');
    await expect(slider).toHaveAttribute('aria-valuetext', 'Measure 8 of 8');
    await expect(next).toBeEnabled();
  });
}

test('the Chinese playback slider handles a pickup in 6/8 without counting beats', async ({ page }) => {
  const title = `6/8 pickup ${randomUUID()}`;
  const note = (duration: number, type: string) =>
    `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${duration}</duration><type>${type}</type>${duration === 6 ? '<dot/>' : ''}</note>`;
  const xml = `<score-partwise version="3.1">
    <work><work-title>${title}</work-title></work>
    <part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
    <part id="P1">
      <measure number="0" implicit="yes">
        <attributes><divisions>2</divisions><time><beats>6</beats><beat-type>8</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
        ${note(1, 'eighth')}
      </measure>
      <measure number="1">${note(6, 'half')}</measure>
      <measure number="2">${note(6, 'half')}</measure>
    </part>
  </score-partwise>`;
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles({
    name: 'pickup.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
  await page.getByRole('button', { name: '下一小节', exact: true }).click();
  const slider = page.getByRole('slider', { name: '播放位置' });
  await expect(slider).toHaveValue('0.5');
  await page.getByRole('button', { name: '停止并回到开头' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(slider).toBeFocused();

  await expect(slider).toHaveAttribute('aria-valuetext', '第 2 小节，共 3 小节');
  await page.keyboard.press('ArrowLeft');
  await expect(slider).toHaveValue('0.45');
  await expect(slider).toHaveAttribute('aria-valuetext', '第 1 小节，共 3 小节');
  await page.keyboard.press('End');
  await expect(slider).toHaveValue('6.5');
  await expect(slider).toHaveAttribute('aria-valuetext', '乐谱结尾');
  await expect(slider).toBeFocused();
});
