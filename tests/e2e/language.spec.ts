import { randomUUID } from 'node:crypto';
import { expect, test } from './helpers/test';
import { createAuthoredScoreXml, ensureRangeFields, ensureSoundDetails } from './helpers/workspace';

test('switches the live instrument warning with the language and keeps the selected sound and practice settings', async ({
  page,
}) => {
  const title = 'Current practice';
  const part = 'Sound';
  const filename = `${randomUUID()}-percussion.musicxml`;
  // The drum kit supports the kick (GM 36) but not the cowbell (GM 56).
  let noteIndex = 0;
  const xml = createAuthoredScoreXml(title, {
    parts: [{ id: 'P1', name: part }],
  })
    .replace('<work>', `<!-- ${filename} --><work>`)
    .replace(
      '</part-name>',
      `</part-name>
      <score-instrument id="P1-kick"><instrument-name>Kick</instrument-name></score-instrument>
      <score-instrument id="P1-cowbell"><instrument-name>Cowbell</instrument-name></score-instrument>
      <midi-instrument id="P1-kick"><midi-channel>10</midi-channel><midi-unpitched>37</midi-unpitched></midi-instrument>
      <midi-instrument id="P1-cowbell"><midi-channel>10</midi-channel><midi-unpitched>57</midi-unpitched></midi-instrument>`,
    )
    .replace(/<pitch>.*?<\/pitch>\s*(<duration>4<\/duration>)/g, (_, duration: string) => {
      const id = noteIndex++ === 0 ? 'P1-cowbell' : 'P1-kick';
      return `<unpitched><display-step>C</display-step><display-octave>4</display-octave></unpitched>${duration}<instrument id="${id}"/>`;
    });

  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles({
    name: filename,
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('76');
  await ensureRangeFields(page);
  await page.getByRole('spinbutton', { name: 'Loop end measure', exact: true }).fill('3');
  await expect(page.getByRole('button', { name: 'End loop', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next measure', exact: true }).click();

  const sound = await ensureSoundDetails(page);
  await sound.getByRole('button', { name: /^Set instruments by part/ }).click();
  const instrument = sound.locator('.part-instrument-field select');
  await instrument.selectOption('drums');
  const warning = sound.getByRole('status');
  const englishWarning = `In ${part}, 1 notes have no supported GM percussion number`;
  await expect(warning).toContainText(englishWarning);
  await expect(instrument.locator('option:checked')).toHaveText('Electronic drums');
  const position = page.getByRole('slider', { name: 'Playback position' });
  await expect(position).toHaveValue('4');

  await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  await expect(instrument.locator('option:checked')).toHaveText('电子鼓');
  await expect(warning).toContainText(`${part}有 1 个音符缺少支持的 GM 打击乐编号`);
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await expect(instrument).toHaveAccessibleName(`声部乐器 ${part}`);
  await expect(page.getByRole('spinbutton', { name: '速度', exact: true })).toHaveValue('76');
  await expect(page.getByRole('button', { name: '结束循环', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '编辑范围', exact: true })).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('spinbutton', { name: '循环结束小节', exact: true })).toHaveValue('3');
  await expect(page.getByRole('slider', { name: '播放位置' })).toHaveValue('4');

  await page.getByRole('combobox', { name: '语言' }).selectOption('en');
  await expect(warning).toContainText(englishWarning);
  await expect(instrument.locator('option:checked')).toHaveText('Electronic drums');
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await expect(page.getByRole('spinbutton', { name: 'Tempo', exact: true })).toHaveValue('76');
  await expect(page.getByRole('button', { name: 'End loop', exact: true })).toBeVisible();
  await expect(position).toHaveValue('4');

  const activeRow = page.locator('.saved-document-list li:has(button.active)');
  const docId = await activeRow.getAttribute('data-document-id');
  expect(docId).toBeTruthy();
  await expect
    .poll(async () => (await (await page.request.get(`/api/library/${docId}`)).json()).session)
    .toMatchObject({ partInstruments: { P1: 'drums' }, tempo: 76, loop: true, loopEnd: 3, position: 4 });
  await page.reload();
  await page.locator(`.saved-document-list li[data-document-id="${docId}"] button`).click();
  await ensureSoundDetails(page);
  await expect(sound.getByLabel('Arrangement for the whole score').locator('option:checked')).toHaveText(
    'Current arrangement',
  );
  await sound.getByRole('button', { name: /^Set instruments by part/ }).click();
  await expect(instrument.locator('option:checked')).toHaveText('Electronic drums');
  await expect(warning).toContainText(englishWarning);
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await expect(position).toHaveValue('4');
});

test.describe('Unsupported system language', () => {
  test.use({ locale: 'de-DE', timezoneId: 'UTC' });

  test('falls back to English and formats scan dates in the selected app language', async ({ page }) => {
    const job = {
      id: randomUUID(),
      status: 'done',
      originalName: 'Etüde · 练习曲.pdf',
      createdAt: '2025-01-14T12:00:00Z',
    };
    await page.route('**/api/jobs', (route) => route.fulfill({ json: { jobs: [job], retentionDays: 7 } }));
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page).toHaveTitle('ScoreCraft | Sheet music practice');
    await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('en');
    await page.locator('details.library-management > summary').click();
    await page.getByRole('button', { name: 'Scan archive', exact: true }).click();
    const scan = page.locator(`[data-job-id="${job.id}"]`);
    await expect(scan.getByRole('button', { name: `Open scan: ${job.originalName}` })).toBeVisible();
    await expect(scan.locator('small')).toHaveText('January 14');

    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(scan.getByRole('button', { name: `打开扫描：${job.originalName}` })).toBeVisible();
    await expect(scan.locator('small')).toHaveText('1月14日');
  });
});

test.describe('Simplified Chinese system language', () => {
  test.use({ locale: 'zh-CN' });

  test('opens in Chinese, keeps score data across a switch, and remembers the English override', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(page).toHaveTitle('谱间 · ScoreCraft');
    await expect(page.getByRole('heading', { name: '从一页谱开始' })).toBeVisible();
    const selector = page.getByRole('combobox', { name: '语言' });
    await expect(selector).toHaveValue('zh-CN');

    // The title is also a translated UI label. Score metadata must never go through the catalog.
    const title = '当前练习';
    const filename = `${randomUUID()}-乐谱.musicxml`;
    // Leave an ottava line open so the renderer has a live warning to translate.
    const xml = createAuthoredScoreXml(title, { composer: 'Tempo' })
      .replace('<work>', `<!-- ${filename} --><work>`)
      .replace(
        '<note>',
        '<direction><direction-type><octave-shift type="up" size="8"/></direction-type></direction><note>',
      );
    await page.getByLabel('导入乐谱文件').setInputFiles({
      name: filename,
      mimeType: 'application/xml',
      buffer: Buffer.from(xml),
    });
    await expect(page.locator('.score-heading h2')).toHaveText(title);
    await expect(page.getByLabel('乐谱排版兼容提示')).toContainText('有 1 处八度移位线缺少结束标记');
    await page.getByRole('button', { name: '下一小节', exact: true }).click();
    await expect(page.locator('.timeline-labels')).toContainText('小节 02 / 04');
    await selector.selectOption('en');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('.timeline-labels')).toContainText('Measure 02 / 04');
    await expect(page.locator('.score-heading h2')).toHaveText(title);
    await expect(page.locator('.score-heading p')).toHaveText('Tempo');
    await expect(page.getByLabel('Score layout warnings')).toContainText('Octave shifts without an end marker: 1.');
    await expect(page.getByRole('button', { name: 'Next measure', exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('en');
    await expect(page.getByRole('button', { name: 'Resume practice', exact: true })).toBeVisible();
    await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
    await page.reload();
    await expect(page.getByRole('combobox', { name: '语言' })).toHaveValue('zh-CN');
    await expect(page.getByRole('button', { name: '继续练习', exact: true })).toBeVisible();
  });
});
