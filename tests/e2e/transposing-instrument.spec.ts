import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test, type Page } from './helpers/test';
import {
  createAuthoredScoreXml,
  ensureExportDetails,
  ensureNoteCorrection,
  ensurePlaybackOptions,
  ensureSoundDetails,
} from './helpers/workspace';

const transpose = '<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic></transpose>';
const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
type AudioProbe = typeof window & {
  __scorecraftAudio: { events: { type: string; frequency: number }[] };
  __scorecraftAudioRms(): number;
};

async function download(page: Page, name: RegExp) {
  await ensureExportDetails(page);
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name }).click();
  return readFile((await (await waiting).path())!);
}

function wavPitch(bytes: Buffer): number {
  expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
  expect(bytes.readUInt16LE(22)).toBe(2);
  expect(bytes.readUInt16LE(34)).toBe(16);
  const rate = bytes.readUInt32LE(24);
  const start = Math.round(rate * 0.15);
  const end = Math.round(rate * 0.65);
  let best = { midi: 0, power: 0 };
  // Measure the dominant pitch of the downloaded PCM, not just the oscillator setup.
  for (let midi = 50; midi <= 66; midi++) {
    const angular = (Math.PI * 2 * frequency(midi)) / rate;
    let real = 0;
    let imaginary = 0;
    for (let sample = start; sample < end; sample++) {
      const value = bytes.readInt16LE(44 + sample * 4) / 32768;
      real += value * Math.cos(angular * sample);
      imaginary += value * Math.sin(angular * sample);
    }
    const power = (real ** 2 + imaginary ** 2) / (end - start) ** 2;
    if (power > best.power) best = { midi, power };
  }
  expect(best.power).toBeGreaterThan(0.00001);
  return best.midi;
}

test('a B-flat clarinet keeps written pitch on the page and sounds at concert pitch', async ({ page }, testInfo) => {
  await page.addInitScript({ path: resolve('scripts/inspect-audio.mjs') });
  await page.goto('/');
  const title = `Clarinet written pitch ${Date.now()}`;
  const fixture = createAuthoredScoreXml(title, {
    measures: 1,
    parts: [{ id: 'P1', name: 'B-flat clarinet' }],
  });
  async function open(page: Page, scoreTitle: string, xml: string) {
    await page.getByLabel('Import score file').setInputFiles({
      name: 'clarinet.musicxml',
      mimeType: 'application/xml',
      buffer: Buffer.from(xml),
    });
    await expect(page.locator('.score-heading h2')).toHaveText(scoreTitle);
    const head = page.locator('.score-paper svg path.vf-notehead').first();
    await expect(head).toBeVisible();
    return await head.getAttribute('d');
  }
  const reference = await page.context().newPage();
  await reference.goto('/');
  const referenceTitle = `${title} reference`;
  const writtenC = await open(reference, referenceTitle, fixture.replace(title, referenceTitle));
  const controlMidi = await download(reference, /^MIDI/);
  expect(controlMidi[controlMidi.indexOf(Buffer.from([0, 0x90])) + 2]).toBe(60);
  await reference.close();
  const importedC = await open(page, title, fixture.replace('</attributes>', `${transpose}</attributes>`));
  expect(importedC).toEqual(writtenC);
  await testInfo.attach('engraved written C4', {
    body: await page.locator('.score-paper svg').first().screenshot(),
    contentType: 'image/png',
  });

  await ensureNoteCorrection(page);
  await page.locator('#note-select').selectOption({ index: 1 });
  const editor = page.locator('#correct-pitch');
  await expect(editor).toHaveValue('60');
  await expect(page.locator('.note-original')).toContainText('C4');
  await ensureSoundDetails(page);
  await page.getByRole('button', { name: /^Set instruments by part/ }).click();
  await page.getByLabel('Instrument for B-flat clarinet', { exact: true }).selectOption('synth-pad');

  const sineFrequencies = () =>
    page.evaluate(() =>
      (window as AudioProbe).__scorecraftAudio.events
        .filter((event) => event.type === 'sine')
        .map((event) => event.frequency),
    );
  for (const [shift, expected] of [
    [0, 58],
    [1, 59],
  ]) {
    if (shift) {
      await ensurePlaybackOptions(page);
      await page.getByRole('button', { name: 'Raise by one semitone', exact: true }).click();
      await expect(page.locator('.score-paper svg path.vf-notehead').first()).not.toHaveAttribute('d', writtenC!);
    }
    const previous = (await sineFrequencies()).length;
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect.poll(async () => (await sineFrequencies()).length).toBe(previous + 1);
    const liveFrequency = (await sineFrequencies()).at(-1)!;
    await expect.poll(() => page.evaluate(() => (window as AudioProbe).__scorecraftAudioRms())).toBeGreaterThan(0.001);
    await page.getByRole('button', { name: 'Stop and return to the beginning' }).click();

    const midi = await download(page, /^MIDI/);
    expect(midi.toString('ascii', 0, 4)).toBe('MThd');
    const onset = midi.indexOf(Buffer.from([0, 0x90]));
    expect(onset).toBeGreaterThan(14);
    const midiPitch = midi[onset + 2];
    expect(midi[onset + 3]).toBeGreaterThan(0);
    const wav = await download(page, /^WAV/);
    const pcmPitch = wavPitch(wav);
    await testInfo.attach(`concert pitch at practice shift ${shift}`, {
      body: JSON.stringify({ shift, liveFrequency, midiPitch, pcmPitch }),
      contentType: 'application/json',
    });
    expect(liveFrequency).toBeCloseTo(frequency(expected), 3);
    expect(midiPitch).toBe(expected);
    expect(pcmPitch).toBe(expected);
  }

  const xml = (await download(page, /^MusicXML/)).toString();
  expect(xml).toContain(transpose);
  expect(xml).toContain('<step>D</step><alter>-1</alter><octave>4</octave>');
  await expect(editor).toHaveValue('60');

  const saved = await page.request.get('/api/library').then((response) => response.json());
  const savedId = saved.documents.find((document: { title: string }) => document.title === title).id;
  await expect
    .poll(async () => {
      const doc = await page.request
        .get(`/api/library/${encodeURIComponent(savedId)}`)
        .then((response) => response.json());
      return [doc.xml.includes(transpose), doc.xml.includes('<step>C</step><octave>4</octave>'), doc.session.transpose];
    })
    .toEqual([true, true, 1]);
});
