import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { ensureExportDetails, ensureReviewDetails, ensureScoreOptions } from './helpers/workspace';

const NS = 'http://www.musicxml.org/ns/musicxml';
const DOCTYPE =
  '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">';
const part = `<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part>`;
const credit = '<credit page="1"><credit-words>Printed heading</credit-words></credit>';

// Authored inline: the standards-style default-namespace form with no work or identification.
const noHeader = `<?xml version="1.0" encoding="UTF-8"?>
${DOCTYPE}
<score-partwise version="4.0" xmlns="${NS}"><defaults><scaling><millimeters>7</millimeters><tenths>40</tenths></scaling></defaults>${credit}${part}</score-partwise>`;
// Movement headings and an identification that already has encoding but no creator.
const partial = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0" xmlns="${NS}"><movement-number>2</movement-number><movement-title>Second movement</movement-title><identification><encoding><software>Inline test</software></encoding></identification>${credit}${part}</score-partwise>`;
// Unqualified (no namespace) input must stay unqualified.
const unqualified = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">${part}</score-partwise>`;

async function importAndEdit(page: Page, xml: string, title: string, composer: string) {
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles({
    name: 'inline.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-paper svg').first()).toBeVisible();
  await ensureScoreOptions(page);
  await page.getByRole('button', { name: 'Edit score title', exact: true }).click();
  await page.getByLabel('Score title', { exact: true }).fill(title);
  await page.getByLabel('Composer', { exact: true }).fill(composer);
  await page.getByRole('button', { name: 'Save title and composer', exact: true }).click();
  await expect(page.locator('.score-heading h2')).toHaveText(title);
}

async function download(page: Page) {
  await ensureExportDetails(page);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: /^MusicXML/ }).click();
  return new TextDecoder('utf-8', { fatal: true }).decode(await readFile((await (await pending).path())!));
}

/** Parse in real Chrome and describe every root child and the added header, namespace-aware. */
const inspect = (page: Page, text: string) =>
  page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    const root = doc.documentElement;
    const kids = Array.from(root.children);
    const ns = (el: Element | undefined) => el?.namespaceURI ?? null;
    const byLocal = (name: string) => kids.find((el) => el.localName === name);
    const identification = byLocal('identification');
    const work = byLocal('work');
    return {
      parseError: doc.getElementsByTagName('parsererror').length,
      rootNs: ns(root),
      order: kids.map((el) => el.localName),
      workNs: ns(work),
      workTitle: work?.children[0]?.localName === 'work-title' ? work.children[0].textContent : null,
      workTitleNs: ns(work?.children[0]),
      identificationNs: ns(identification),
      creatorNs: ns(identification?.querySelector('*|creator') ?? undefined),
      identification: identification ? Array.from(identification.children).map((el) => el.localName) : [],
      composer: Array.from(identification?.children ?? [])
        .filter((el) => el.localName === 'creator' && el.getAttribute('type') === 'composer')
        .map((el) => el.textContent),
      emptyNsAttrs: (source.match(/xmlns=""/g) ?? []).length,
    };
  }, text);

test('title and composer added to default-namespace MusicXML stay in the MusicXML namespace and header order', async ({
  page,
}) => {
  await importAndEdit(page, noHeader, 'Edited 题名', 'Edited 作曲');
  const exported = await download(page);
  expect(exported).not.toContain('xmlns=""');
  const seen = await inspect(page, exported);
  expect(seen).toMatchObject({
    parseError: 0,
    rootNs: NS,
    workNs: NS,
    workTitle: 'Edited 题名',
    workTitleNs: NS,
    identificationNs: NS,
    creatorNs: NS,
    composer: ['Edited 作曲'],
    emptyNsAttrs: 0,
  });
  // Source children survive untouched and in their original order after the new header.
  expect(seen.order).toEqual(['work', 'identification', 'defaults', 'credit', 'part-list', 'part']);
  expect(exported).toContain('Printed heading');

  // Undo returns the original header-less score.
  await ensureReviewDetails(page);
  await page.getByRole('button', { name: /Undo correction/ }).click();
  await expect(page.locator('.score-heading h2')).not.toHaveText('Edited 题名');
  const undone = await inspect(page, await download(page));
  expect(undone.order).toEqual(['defaults', 'credit', 'part-list', 'part']);
  expect(undone.rootNs).toBe(NS);
  expect(undone.emptyNsAttrs).toBe(0);
});

test('movement headings and encoding-only identification keep MusicXML child order', async ({ page }) => {
  await importAndEdit(page, partial, 'Work title', 'Composer name');
  const exported = await download(page);
  const seen = await inspect(page, exported);
  expect(seen.emptyNsAttrs).toBe(0);
  expect(seen.workNs).toBe(NS);
  expect(seen.identificationNs).toBe(NS);
  expect(seen.creatorNs).toBe(NS);
  expect(seen.order).toEqual([
    'work',
    'movement-number',
    'movement-title',
    'identification',
    'credit',
    'part-list',
    'part',
  ]);
  expect(seen.identification).toEqual(['creator', 'encoding']);
  expect(seen.composer).toEqual(['Composer name']);
});

test('unqualified MusicXML stays unqualified after a title edit', async ({ page }) => {
  await importAndEdit(page, unqualified, 'Plain title', 'Plain composer');
  const exported = await download(page);
  const seen = await inspect(page, exported);
  expect(exported).not.toContain('xmlns');
  expect(seen).toMatchObject({ rootNs: null, workNs: null, identificationNs: null, workTitle: 'Plain title' });
  expect(seen.order).toEqual(['work', 'identification', 'part-list', 'part']);
});
