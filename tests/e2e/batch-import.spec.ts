import { randomUUID } from 'node:crypto';
import { test, expect } from './helpers/test';
import { createAuthoredScoreXml } from './helpers/workspace';

test('several MusicXML files chosen at once each become a saved score', async ({ page }) => {
  const stamp = `Batch ${Date.now()}`;
  const titles = [1, 2, 3].map((n) => `${stamp} ${n}`);
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles(
    titles.map((title) => ({
      name: `${title}.musicxml`,
      mimeType: 'application/xml',
      buffer: Buffer.from(createAuthoredScoreXml(title, { measures: 2 })),
    })),
  );
  // The first file opens; the others wait in My scores.
  await expect(page.locator('.score-heading h2')).toHaveText(titles[0]);
  await expect(page.locator('.desk > .notice')).toContainText('Imported 3 of 3 files into My scores.');
  await expect
    .poll(async () => {
      const data = await page.request.get('/api/library').then((response) => response.json());
      return titles.filter((title) => data.documents?.some((doc: { title: string }) => doc.title === title)).length;
    })
    .toBe(3);
});

test('several scans dropped at once each get their own recognition, even past the queue limit', async ({ page }) => {
  const title = `Batch scan ${Date.now()}`;
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const submitted: string[] = [];
  const polls = new Map<string, number>();
  let refused = 0;
  await page.route('**/api/health', (route) =>
    route.fulfill({
      json: {
        ok: true,
        engine: { available: true, name: 'Audiveris', version: 'mocked' },
        limits: { maxUploadBytes: 50 * 1024 * 1024 },
      },
    }),
  );
  await page.route('**/api/jobs', (route) => route.fulfill({ json: { jobs: [], retentionDays: 7 } }));
  // The mocked service holds two unfinished scans at a time, like a small local queue.
  await page.route('**/api/recognize', (route) => {
    const unfinished = submitted.filter((id) => (polls.get(id) ?? 0) < 2).length;
    if (unfinished >= 2) {
      refused++;
      return route.fulfill({ status: 429, json: { error: 'The scan queue is full. Try again shortly.' } });
    }
    const id = ids[submitted.length];
    submitted.push(id);
    return route.fulfill({ json: { id } });
  });
  for (const id of ids) {
    await page.route(`**/api/jobs/${id}`, (route) => {
      const count = (polls.get(id) ?? 0) + 1;
      polls.set(id, count);
      return route.fulfill({
        json:
          count >= 2
            ? { id, status: 'done', resultUrl: `/api/jobs/${id}/score`, warnings: [] }
            : { id, status: 'running', message: 'Page 1' },
      });
    });
    await page.route(`**/api/jobs/${id}/score`, (route) =>
      route.fulfill({
        contentType: 'application/vnd.recordare.musicxml+xml',
        body: createAuthoredScoreXml(`${title} ${ids.indexOf(id) + 1}`, { measures: 2 }),
      }),
    );
  }
  const health = page.waitForResponse((response) => response.url().endsWith('/api/health'));
  await page.goto('/');
  await health;
  await page
    .getByLabel('Import score file')
    .setInputFiles(
      [1, 2, 3].map((n) => ({ name: `page-${n}.png`, mimeType: 'image/png', buffer: Buffer.from(`mock image ${n}`) })),
    );
  await expect(page.locator('.desk > .notice')).toContainText('Imported 3 of 3 files into My scores.', {
    timeout: 20_000,
  });
  expect(submitted).toEqual(ids);
  expect(refused).toBeGreaterThan(0);
  await expect(page.locator('.score-heading h2')).toHaveText(`${title} 1`);
});
