import { expect, test } from './helpers/test';
import { createAuthoredScoreXml } from './helpers/workspace';

test('library search ignores Latin accents without changing saved scores or Japanese voicing', async ({ page }) => {
  const title = 'Étude';
  const composer = 'Gabriel Fauré';
  // Neither the title nor the composer can match through the source filename.
  const source = 'dossier-résumé.musicxml';
  await page.goto('/');
  const file = page.getByLabel('Import score file');
  const scores = [title, '春の曲', 'ガク', 'カク', 'Prelude', 'Waltz', 'March', 'Rondo'];
  let targetUrl = '';
  for (const [index, score] of scores.entries()) {
    const filename = index === 0 ? source : `score-${index}.musicxml`;
    const response = page.waitForResponse(
      (r) => r.url().includes('/api/library/') && r.request().method() === 'PUT' && r.ok(),
    );
    await file.setInputFiles({
      name: filename,
      mimeType: 'application/xml',
      buffer: Buffer.from(createAuthoredScoreXml(score, { composer: index === 0 ? composer : 'Test composer' })),
    });
    await expect(page.locator('.score-heading h2')).toHaveText(score);
    const saved = await response;
    if (index === 0) targetUrl = saved.url();
  }

  const search = page.getByRole('searchbox', { name: 'Find a score' });
  const rows = page.locator('.saved-document-list li');
  const target = page.getByRole('button', { name: `Open score: ${title}`, exact: true });
  await expect(search).toBeVisible();
  await expect(target).toBeVisible();
  const total = await rows.count();
  expect(total).toBeGreaterThanOrEqual(scores.length);

  await search.pressSequentially('etude faure');
  await expect(search).toHaveValue('etude faure');
  await expect(page.locator('.library-search-status')).toHaveText(`Showing 1 of ${total} scores`);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Saved');
  await expect(rows.first()).toContainText(composer);
  await expect(rows.first()).toContainText(source);
  await target.click();
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await expect(target).toHaveAttribute('aria-current', 'true');

  for (const query of ['ＦＡＵＲＥ etude', 'E\u0301tude Faure\u0301', 'resume']) {
    await search.fill(query);
    await expect(rows).toHaveCount(1);
    await expect(target).toHaveAttribute('aria-current', 'true');
  }

  for (const [query, score] of [
    ['春', '春の曲'],
    ['カク', 'カク'],
    ['カ\u3099ク', 'ガク'],
  ]) {
    await search.fill(query);
    await expect(rows).toHaveCount(1);
    await expect(page.getByRole('button', { name: `Open score: ${score}`, exact: true })).toBeVisible();
  }

  await page.getByRole('button', { name: 'Clear search' }).click();
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(rows).toHaveCount(total);
  await expect(target).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  const stored = await page.request.get(targetUrl).then((r) => r.json());
  expect(stored).toMatchObject({ title, composer, source });
});
