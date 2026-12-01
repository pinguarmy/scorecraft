import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from './helpers/test';
import { createAuthoredScoreXml } from './helpers/workspace';

type Copy = {
  find: string;
  clear: string;
  open: (title: string) => string;
  shown: (n: number, total: number) => string;
};
const copy: Record<'en-US' | 'zh-CN', Copy & { importLabel: string; none: (q: string) => string }> = {
  'en-US': {
    importLabel: 'Import score file',
    find: 'Find a score',
    clear: 'Clear search',
    open: (title) => `Open score: ${title}`,
    shown: (n, total) => `Showing ${n} of ${total} scores`,
    none: (q) => `No score matches “${q}”.`,
  },
  'zh-CN': {
    importLabel: '导入乐谱文件',
    find: '查找乐谱',
    clear: '清除搜索',
    open: (title) => `打开乐谱：${title}`,
    shown: (n, total) => `显示 ${n} / ${total} 份乐谱`,
    none: (q) => `没有找到与“${q}”相符的乐谱。`,
  },
};

async function importScore(page: Page, label: string, title: string, composer: string, filename: string) {
  await page.getByLabel(label).setInputFiles({
    name: filename,
    mimeType: 'application/xml',
    buffer: Buffer.from(createAuthoredScoreXml(title, { composer })),
  });
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await expect
    .poll(async () => {
      const data = await page.request.get('/api/library').then((r) => r.json());
      return data.documents.some(
        (d: { title: string; composer: string }) => d.title === title && d.composer === composer,
      );
    })
    .toBe(true);
}

for (const locale of ['en-US', 'zh-CN'] as const) {
  test.describe(`library discovery (${locale})`, () => {
    test.use({ locale });

    test('a growing saved library can be searched and same-title scores told apart', async ({ page }) => {
      const c = copy[locale];
      const stamp = randomUUID().slice(0, 8);
      const twin = `Sonatina ${stamp}`;
      await page.goto('/');
      const search = page.getByRole('searchbox', { name: c.find });
      const rows = page.locator('.saved-document-list li');
      // The test server's library is shared, even though browser contexts are isolated.
      const initial = await page.request.get('/api/library').then((r) => r.json());
      await expect(rows).toHaveCount(initial.documents.length);
      await expect(search).toHaveCount(initial.documents.length < 8 ? 0 : 1);

      for (let i = 1; i <= 7; i++)
        await importScore(page, c.importLabel, `Étude ${i} ${stamp}`, 'Czerny', `etude-${i}.musicxml`);
      await importScore(page, c.importLabel, twin, 'Clementi', `clementi-${stamp}.musicxml`);
      await importScore(page, c.importLabel, twin, 'Kuhlau', `kuhlau-${stamp}.musicxml`);

      await expect(search).toBeVisible();
      const total = await rows.count();
      expect(total).toBeGreaterThanOrEqual(9);

      // Same title: composer and source filename are what distinguish the two rows.
      await search.fill(twin);
      await expect(rows).toHaveCount(2);
      await expect(page.locator('.library-search-status')).toHaveText(c.shown(2, total));
      await expect(rows.filter({ hasText: 'Clementi' })).toContainText(`clementi-${stamp}.musicxml`);
      await expect(rows.filter({ hasText: 'Kuhlau' })).toContainText(`kuhlau-${stamp}.musicxml`);

      // Filename and composer are searchable; saved state stays truthful in the filtered row.
      await search.fill(`kuhlau ${stamp}`);
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText(locale === 'zh-CN' ? '已保存' : 'Saved');
      await rows
        .first()
        .getByRole('button', { name: c.open(twin) })
        .click();
      await expect(page.locator('.score-heading h2')).toHaveText(twin);
      await expect(page.locator('.score-heading')).toContainText('Kuhlau');
      await expect(rows.first().locator('.recent-item')).toHaveClass(/active/);

      // No match: explain it, then recover with the clear button and keyboard focus intact.
      await search.fill(`zzz-${stamp}`);
      await expect(rows).toHaveCount(0);
      await expect(page.locator('.library-search-status')).toHaveText(c.none(`zzz-${stamp}`));
      await page.getByRole('button', { name: c.clear }).click();
      await expect(rows).toHaveCount(total);
      await expect(search).toHaveValue('');
      await expect(search).toBeFocused();
      await expect(page.locator('html')).toHaveAttribute('lang', locale === 'zh-CN' ? 'zh-CN' : 'en');
    });
  });
}
