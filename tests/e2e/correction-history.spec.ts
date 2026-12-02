import { expect, test } from './helpers/test';
import { ensureNoteCorrection, ensureReviewDetails, ensureScoreOptions } from './helpers/workspace';

test('undo after renaming a corrected score reverts one edit at a time', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try a sample score' }).click();
  const heading = page.locator('.score-heading h2');
  await expect(heading).toContainText('First Light');
  const originalTitle = await heading.innerText();
  await ensureReviewDetails(page);
  await ensureNoteCorrection(page);
  const note = page.locator('#note-select');
  await note.selectOption({ index: 1 });
  const pitch = page.locator('#correct-pitch');
  const originalPitch = Number(await pitch.inputValue());
  await pitch.selectOption(String(originalPitch + 2));
  await page.getByRole('button', { name: 'Apply pitch correction' }).click();
  await ensureScoreOptions(page);
  await page.getByRole('button', { name: 'Edit score title', exact: true }).click();
  await page.getByLabel('Score title', { exact: true }).fill('Rehearsal copy');
  await page.getByRole('button', { name: 'Save title and composer', exact: true }).click();
  await expect(heading).toHaveText('Rehearsal copy');

  const undo = page.getByRole('button', { name: /Undo correction/ });
  await undo.click();
  await expect(heading).toHaveText(originalTitle);
  await note.selectOption({ index: 1 });
  await expect(pitch).toHaveValue(String(originalPitch + 2));
  await undo.click();
  await note.selectOption({ index: 1 });
  await expect(pitch).toHaveValue(String(originalPitch));
  await expect(undo).toBeDisabled();
});
