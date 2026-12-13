import { test, expect } from './helpers/test';
import { readFile } from 'node:fs/promises';
import { ensureScoreOptions } from './helpers/workspace';

// A visual inspection found a real renderer bug missed by transport-only checks.
test('actual OSMD iterator cursor follows restored position, metadata reload and repeat rewind', async ({ page }) => {
  await page.goto('/');
  const firstXml = (await readFile('public/samples/first-light.musicxml', 'utf8')).replace(
    '<score-partwise',
    '<!--cursor-' + Date.now() + '--><score-partwise',
  );
  await page
    .getByLabel('Import score file')
    .setInputFiles({ name: 'first-light.musicxml', mimeType: 'application/xml', buffer: Buffer.from(firstXml) });
  await expect(page.locator('.score-heading h2')).toContainText('First Light');
  const slider = page.getByLabel('Playback position', { exact: true });
  await slider.evaluate((element) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, '17');
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const cursorHost = page.locator('.score-render-host');
  await expect(cursorHost).toHaveAttribute('data-source-measure', '5');
  await expect.poll(async () => Number(await cursorHost.getAttribute('data-source-beat'))).toBe(16);
  await ensureScoreOptions(page);
  await page.getByRole('button', { name: 'Edit score title', exact: true }).click();
  await page.getByLabel('Score title', { exact: true }).fill('游标同步回归');
  await page.getByRole('button', { name: 'Save title and composer', exact: true }).click();
  await expect(page.locator('.score-heading h2')).toHaveText('游标同步回归');
  await expect(cursorHost).toHaveAttribute('data-source-measure', '5');
  await page.reload();
  await page.getByRole('button', { name: 'Open score: 游标同步回归', exact: true }).click();
  await expect(slider).toHaveValue('17');
  await expect(cursorHost).toHaveAttribute('data-source-measure', '5');
  const xml = (await readFile('public/samples/repeat-study.musicxml', 'utf8')).replace(
    '<score-partwise',
    '<!--repeat-cursor-' + Date.now() + '--><score-partwise',
  );
  await page
    .getByLabel('Import score file')
    .setInputFiles({ name: 'repeat-cursor.musicxml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await expect(page.locator('.score-heading h2')).toContainText('Returning Steps');
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('240');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  let prior = 0;
  let rewound = false;
  await expect
    .poll(
      async () => {
        const current = Number(await slider.inputValue());
        if (prior - current > 1) rewound = true;
        prior = current;
        return rewound;
      },
      { timeout: 10000, intervals: [70] },
    )
    .toBeTruthy();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(cursorHost).toHaveAttribute('data-source-measure', '2');
  await expect(cursorHost).toHaveAttribute('data-source-beat', '4');
});
