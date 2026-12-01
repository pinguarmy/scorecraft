import { test, expect } from './helpers/test';

const unavailableHealth = {
  ok: true,
  engine: {
    available: false,
    name: 'Audiveris',
    detail: 'Audiveris 不可用。请运行 npm run setup:omr，或设置 AUDIVERIS_BIN。',
  },
  limits: { maxUploadBytes: 20 * 1024 * 1024 },
};

test('browser source mode keeps Audiveris setup guidance and license navigation', async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill({ json: unavailableHealth }));
  await page.goto('/');

  await page.locator('details.library-management > summary').click();
  const engine = page.locator('.engine-panel');
  await expect(engine.getByText('Audiveris 未安装', { exact: true })).toBeVisible();
  await engine.getByText('如何启用扫描识别', { exact: true }).click();
  await expect(engine.locator('code')).toHaveText('npm run setup:omr');
  await expect(engine).toContainText('AUDIVERIS_BIN');

  await page.locator('details.about-panel > summary').click();
  const license = page.getByRole('link', { name: '阅读完整许可证' });
  await expect(license).toHaveAttribute('target', '_blank');
  await expect(license).not.toHaveAttribute('download');

  await page.getByLabel('导入乐谱文件').setInputFiles({
    name: 'printed-score.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.4\n'),
  });
  await expect(page.getByRole('alert')).toContainText('npm run setup:omr');
  await expect(page.getByRole('alert')).toContainText('MusicXML 文件仍可直接导入');
});
