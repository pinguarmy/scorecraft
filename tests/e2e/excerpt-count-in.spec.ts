import { test, expect, type Page } from './helpers/test';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readScore } from '../../src/music/index';
import {
  createAuthoredScoreXml,
  ensureExportDetails,
  ensureMeasureControls,
  ensurePlaybackOptions,
  ensureSoundDetails,
} from './helpers/workspace';

const out = process.env.SCORECRAFT_EVIDENCE_DIR || 'evidence/v0.3';
async function openDemo(page: Page, repeat = false) {
  await page.goto('/');
  await page.getByRole('button', { name: repeat ? /Try the repeat practice sample/ : /Try a sample score/ }).click();
  await expect(page.locator('.score-heading h2')).toContainText(repeat ? 'Returning Steps' : 'First Light');
  await expect(page.locator('.score-paper svg').first()).toBeVisible();
}
async function audioClock(page: Page) {
  return page.evaluate(() => (window as any).__scorecraftAudio.contexts[0]?.currentTime ?? 0);
}
async function clockAfter(page: Page, at: number) {
  await expect.poll(() => audioClock(page), { timeout: 6000, intervals: [30, 40, 50] }).toBeGreaterThan(at);
}
async function events(page: Page) {
  return page.evaluate(
    () =>
      (window as any).__scorecraftAudio.events as {
        id: number;
        type: string;
        frequency: number;
        scheduledAt: number;
        observedAt: number;
        stoppedAt: number | null;
      }[],
  );
}
type MidiTrack = {
  name?: string;
  noteOns: { tick: number; pitch: number }[];
  keys: { tick: number; fifths: number; mode: number }[];
  endTick: number;
  tempo?: number;
};

function parseMidi(data: Buffer) {
  expect(data.subarray(0, 4).toString()).toBe('MThd');
  const tracks = data.readUInt16BE(10);
  const ppq = data.readUInt16BE(12);
  let offset = 14;
  const result: MidiTrack[] = [];
  for (let t = 0; t < tracks; t++) {
    expect(data.subarray(offset, offset + 4).toString()).toBe('MTrk');
    const end = offset + 8 + data.readUInt32BE(offset + 4);
    let pos = offset + 8;
    let tick = 0;
    let running = 0;
    const track: MidiTrack = {
      noteOns: [],
      keys: [],
      endTick: 0,
    };
    function variable() {
      let value = 0;
      let b;
      do {
        b = data[pos++];
        value = value * 128 + (b & 127);
      } while (b & 128);
      return value;
    }
    while (pos < end) {
      tick += variable();
      let status = data[pos++];
      if (status < 128) {
        pos--;
        status = running;
      } else if (status < 240) running = status;
      if (status === 255) {
        const type = data[pos++];
        const length = variable();
        if (type === 3) track.name = data.toString('utf8', pos, pos + length);
        if (type === 81) track.tempo = 60_000_000 / data.readUIntBE(pos, length);
        if (type === 0x59) {
          expect(length).toBe(2);
          track.keys.push({ tick, fifths: data.readInt8(pos), mode: data[pos + 1] });
        }
        pos += length;
      } else if (status === 240 || status === 247) pos += variable();
      else {
        const kind = status & 240;
        const pitch = data[pos++];
        if (kind !== 192 && kind !== 208) {
          const velocity = data[pos++];
          if (kind === 144 && velocity) track.noteOns.push({ tick, pitch });
        }
      }
    }
    expect(pos).toBe(end);
    track.endTick = tick;
    result.push(track);
    offset = end;
  }
  expect(offset).toBe(data.length);
  return { ppq, tracks: result };
}
async function saveDownload(page: Page, format: 'MIDI' | 'WAV' | 'MusicXML', name: string) {
  await ensureExportDetails(page);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: new RegExp(`^${format}`) }).click();
  const download = await pending;
  const filename = download.suggestedFilename();
  await download.saveAs(`${out}/${name}`);
  return { filename, bytes: await readFile(`${out}/${name}`) };
}

test.beforeAll(async () => {
  await mkdir(out, { recursive: true });
});

test('same-named parts keep distinct solo controls and practice downloads when reopened', async ({ page }) => {
  await page.goto('/');
  const title = 'Two alto lines';
  const parts = [
    { id: 'high', name: 'Alto' },
    { id: 'low', name: 'Alto' },
  ];
  const xml = createAuthoredScoreXml(title, { measures: 1, parts }).replace(
    /(<part id="low">)([\s\S]*?)(<\/part>)/,
    (_, start, body: string, end) => start + body.replaceAll('<step>C</step>', '<step>G</step>') + end,
  );
  await page
    .getByLabel('Import score file')
    .setInputFiles({ name: 'alto-lines.musicxml', mimeType: 'application/xml', buffer: Buffer.from(xml) });
  await ensureExportDetails(page);
  for (const [i, pitch] of [60, 67].entries()) {
    const label = `Part ${i + 1} · Alto`;
    await page.getByRole('button', { name: `Solo ${label}`, exact: true }).click();
    await expect(page.locator('.export-preview')).toContainText(`Only ${label}`);
    const midi = await saveDownload(page, 'MIDI', `same-name-${i}.mid`);
    expect(midi.filename).toContain(label);
    expect(parseMidi(midi.bytes).tracks.flatMap((track) => track.noteOns.map((note) => note.pitch))).toEqual([pitch]);
  }
  const source = await saveDownload(page, 'MusicXML', 'same-name-source.musicxml');
  expect(source.bytes.toString().match(/<part-name>Alto<\/part-name>/g)).toHaveLength(2);
  await expect(page.locator('.library-save-status')).toContainText('Saved to local library');
  await page.reload();
  await page.getByRole('button', { name: `Open score: ${title}`, exact: true }).click();
  await expect(page.getByRole('button', { name: 'Solo Part 2 · Alto', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('combobox', { name: 'Language' }).selectOption('zh-CN');
  await expect(page.locator('.part-row').nth(1).locator('.part-name')).toHaveText('声部2 · 女低音（Alto）');
});

test('two singers get distinct, accurate MIDI and WAV exports of the same passage', async ({ page }) => {
  await page.goto('/');
  const title = 'Harbour Lights';
  const parts = ['Soprano', 'Alto', 'Tenor', 'Bass'].map((name, i) => ({ name, id: `P${i + 1}` }));
  const xml = createAuthoredScoreXml(title, { measures: 4, parts }).replace(
    /(<part id="P2">)([\s\S]*?)(<\/part>)/,
    (_, start, body: string, end) => start + body.replaceAll('<step>C</step>', '<step>A</step>') + end,
  );
  await page.getByLabel('Import score file').setInputFiles({
    name: 'choir.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await page.getByRole('button', { name: 'Mute Alto', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('90');
  await ensureMeasureControls(page);
  await page.getByRole('spinbutton', { name: 'Loop end measure' }).fill('4');
  await page.getByRole('spinbutton', { name: 'Loop start measure' }).fill('3');
  await page.getByRole('button', { name: 'Loop these measures' }).click();
  await ensureExportDetails(page);
  const range = page.getByLabel('Audio and MIDI export range');
  const preview = page.locator('.export-preview');
  await expect(range).toHaveValue('full');
  await expect(preview).toContainText('Harbour Lights · Without Alto · 90 BPM · Whole score · Original key');
  const accompaniment = await saveDownload(page, 'MIDI', 'without-alto.mid');
  expect(accompaniment.filename).toBe('Harbour Lights - Without Alto - 90 BPM.mid');
  expect(
    parseMidi(accompaniment.bytes)
      .tracks.slice(1)
      .map((track) => track.noteOns.length),
  ).toEqual([4, 0, 4, 4]);
  await range.selectOption('excerpt');

  const waves: Buffer[] = [];
  for (const [i, name, pitch] of [
    [0, 'Soprano', 60],
    [1, 'Alto', 69],
  ] as const) {
    await page.getByRole('button', { name: `Solo ${name}`, exact: true }).click();
    await expect(preview).toContainText(`Harbour Lights · Only ${name} · 90 BPM · Measures 3–4 · Original key`);
    const midi = await saveDownload(page, 'MIDI', `${name}.mid`);
    const wave = await saveDownload(page, 'WAV', `${name}.wav`);
    expect(midi.filename).toBe(`Harbour Lights - ${name} - 90 BPM - mm 3-4.mid`);
    expect(wave.filename).toBe(`Harbour Lights - ${name} - 90 BPM - mm 3-4.wav`);
    const [conductor, ...tracks] = parseMidi(midi.bytes).tracks;
    expect(conductor.name).toBe(title);
    expect(conductor.tempo).toBeCloseTo(90, 3);
    expect(tracks.map((track) => track.name)).toEqual(parts.map((part) => part.name));
    expect(tracks.map((track) => track.noteOns)).toEqual(
      parts.map((_, j) =>
        j === i
          ? [
              { tick: 0, pitch },
              { tick: 1920, pitch },
            ]
          : [],
      ),
    );
    expect(wave.bytes.toString('ascii', 0, 4)).toBe('RIFF');
    const pcm = wave.bytes.subarray(44);
    expect(pcm.some((sample) => sample !== 0)).toBe(true);
    expect(pcm.length / 2 / wave.bytes.readUInt16LE(22) / wave.bytes.readUInt32LE(24)).toBeCloseTo(5.833, 3);
    waves.push(pcm);
  }
  expect(waves[0].equals(waves[1])).toBe(false);
  const musicXml = await saveDownload(page, 'MusicXML', 'whole-choir.musicxml');
  expect(musicXml.filename).toBe('Harbour Lights.musicxml');
  const whole = await readScore(musicXml.bytes);
  expect(whole.parts.map((part) => part.name)).toEqual(parts.map((part) => part.name));
  expect(whole.measures).toHaveLength(4);

  await page
    .locator('select')
    .filter({ has: page.getByRole('option', { name: '简体中文' }) })
    .selectOption('zh-CN');
  await expect(preview).toContainText('MIDI / WAV 导出预览');
  await expect(preview).toContainText('Harbour Lights · 只听 女低音（Alto） · 90 BPM · 第 3–4 小节 · 原调');
  const localized = await saveDownload(page, 'MIDI', 'Alto-zh.mid');
  expect(localized.filename).toBe('Harbour Lights - 女低音（Alto） - 90 BPM - 第 3-4 小节.mid');
  expect(parseMidi(localized.bytes).tracks[2].noteOns).toEqual([
    { tick: 0, pitch: 69 },
    { tick: 1920, pitch: 69 },
  ]);
});

test('downloaded MIDI records the active practice key at the start of an excerpt', async ({ page }, testInfo) => {
  await page.goto('/');
  const title = 'Authored MIDI key signatures';
  const xml = createAuthoredScoreXml(title, { measures: 3 })
    .replace('<time>', '<key><fifths>-3</fifths><mode>major</mode></key><time>')
    .replace(
      '<measure number="3">',
      '<measure number="3"><attributes><key><fifths>0</fifths><mode>minor</mode></key></attributes>',
    );
  await page.getByLabel('Import score file').setInputFiles({
    name: 'key-signatures.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  const full = await saveDownload(page, 'MIDI', 'key-signatures-full.mid');
  expect(parseMidi(full.bytes).tracks[0].keys).toEqual([
    { tick: 0, fifths: -3, mode: 0 },
    { tick: 3840, fifths: 0, mode: 1 },
  ]);

  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'Raise by one semitone', exact: true }).click();
  await ensureMeasureControls(page);
  await page.getByRole('spinbutton', { name: 'Loop end measure' }).fill('3');
  await page.getByRole('spinbutton', { name: 'Loop start measure' }).fill('2');
  await page.getByLabel('Audio and MIDI export range').selectOption('excerpt');
  const excerpt = await saveDownload(page, 'MIDI', 'key-signatures-excerpt.mid');
  expect(excerpt.filename).toMatch(/ - \+1 semitone - mm 2-3\.mid$/);
  const midi = parseMidi(excerpt.bytes);
  expect(midi.tracks[0].keys).toEqual([
    { tick: 0, fifths: 4, mode: 0 },
    { tick: 1920, fifths: -5, mode: 1 },
  ]);
  expect(midi.tracks[1].noteOns).toEqual([
    { tick: 0, pitch: 61 },
    { tick: 1920, pitch: 61 },
  ]);
  expect(midi.tracks[0].endTick).toBe(3840);
  const musicXml = await saveDownload(page, 'MusicXML', 'key-signatures-practice.musicxml');
  const score = await readScore(musicXml.bytes);
  expect(score.measures.map((measure) => measure.key)).toEqual([
    { fifths: 4, mode: 'major' },
    { fifths: 4, mode: 'major' },
    { fifths: -5, mode: 'minor' },
  ]);
  await testInfo.attach('parsed browser MIDI downloads', {
    body: JSON.stringify({ full: parseMidi(full.bytes), excerpt: midi }, null, 2),
    contentType: 'application/json',
  });
});

test('selected measure exports rebase actual MIDI/WAV and preserve the whole XML', async ({ page }) => {
  await openDemo(page);
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('120');
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'Raise by one semitone', exact: true }).click();
  await page.getByRole('button', { name: 'Mute Piano · Left hand', exact: true }).click();
  await ensureMeasureControls(page);
  await page.getByRole('spinbutton', { name: 'Loop end measure' }).fill('4');
  await page.getByRole('spinbutton', { name: 'Loop start measure' }).fill('3');
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'false');
  await ensureExportDetails(page);
  await page.getByLabel('Audio and MIDI export range').selectOption('excerpt');
  const midiFile = await saveDownload(page, 'MIDI', 'excerpt.mid');
  expect(midiFile.filename).toContain(' - mm 3-4');
  const midi = parseMidi(midiFile.bytes);
  expect(midi.ppq).toBe(480);
  expect(midi.tracks[0].tempo).toBeCloseTo(120, 3);
  expect(midi.tracks[1].noteOns).toEqual([
    { tick: 0, pitch: 66 },
    { tick: 480, pitch: 70 },
    { tick: 960, pitch: 68 },
    { tick: 1920, pitch: 63 },
    { tick: 2400, pitch: 65 },
    { tick: 2880, pitch: 68 },
  ]);
  expect(midi.tracks[1].endTick).toBe(3840);
  expect(midi.tracks[2].noteOns).toHaveLength(0);
  expect(midi.tracks[2].endTick).toBe(3840);
  const excerpt = await saveDownload(page, 'WAV', 'excerpt.wav');
  expect(excerpt.filename).toContain(' - mm 3-4');
  const excerptSeconds =
    excerpt.bytes.readUInt32LE(40) / 2 / excerpt.bytes.readUInt16LE(22) / excerpt.bytes.readUInt32LE(24);
  expect(excerptSeconds).toBeCloseTo(4.5, 3);
  const xml = await saveDownload(page, 'MusicXML', 'whole.musicxml');
  const parsed = await readScore(xml.bytes);
  expect(parsed.measures).toHaveLength(8);
  await page.getByLabel('Audio and MIDI export range').selectOption('full');
  const full = await saveDownload(page, 'WAV', 'full.wav');
  expect(full.filename).not.toContain(' - mm 3-4');
  const fullSeconds = full.bytes.readUInt32LE(40) / 2 / full.bytes.readUInt16LE(22) / full.bytes.readUInt32LE(24);
  expect(fullSeconds).toBeCloseTo(16.5, 3);
  await writeFile(
    `${out}/excerpt-summary.json`,
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        range: [3, 4],
        manualLoopEnabled: false,
        tempo: 120,
        transpose: 1,
        leftHandMuted: true,
        midi,
        wavSeconds: { excerpt: excerptSeconds, full: fullSeconds },
        xmlMeasureCount: parsed.measures.length,
        filenames: [midiFile.filename, excerpt.filename, xml.filename],
      },
      null,
      2,
    ),
  );
});

test('a 6/8 count-in and metronome share two dotted-quarter clicks per bar', async ({ page }, testInfo) => {
  await page.addInitScript({ path: path.resolve('scripts/inspect-audio.mjs') });
  await page.goto('/');
  const xml = createAuthoredScoreXml('Dotted-quarter entry', { measures: 1 })
    .replace('<beats>4</beats><beat-type>4', '<beats>6</beats><beat-type>8')
    .replace('<duration>4', '<duration>3')
    .replace('<type>whole</type>', '<type>half</type><dot/>');
  await page.getByLabel('Import score file').setInputFiles({
    name: 'compound-entry.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-heading h2')).toHaveText('Dotted-quarter entry');
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('120');
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'One-measure count-in', exact: true }).click();
  await page.getByRole('button', { name: /Metronome/ }).click();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.click();
  const initialCount = await page.locator('.count-in-status.is-counting').innerText();
  await expect(page.getByLabel('Playback position', { exact: true })).toHaveValue('0');
  await expect
    .poll(async () => (await events(page)).some((e) => e.type === 'sample'), { intervals: [50] })
    .toBeTruthy();
  await expect.poll(() => page.evaluate(() => (window as any).__scorecraftAudioRms())).toBeGreaterThan(0.001);
  await expect(play).toBeVisible();
  const all = await events(page);
  const clicks = all.filter((e) => e.type === 'square');
  const sample = all.find((e) => e.type === 'sample')!;
  const start = clicks[0].scheduledAt;
  const times = clicks.map((e) => e.scheduledAt - start);
  const musicEntry = sample.scheduledAt - start;
  await testInfo.attach('real Web Audio timing', {
    body: JSON.stringify({ initialCount, times, musicEntry }),
    contentType: 'application/json',
  });
  expect(initialCount).toContain('2 beats left');
  expect(clicks).toHaveLength(4);
  [0, 0.75, 1.5, 2.25].forEach((expected, i) => expect(Math.abs(times[i] - expected)).toBeLessThan(0.08));
  expect(Math.abs(musicEntry - 1.5)).toBeLessThan(0.08);
  expect(clicks[0].frequency).toBeGreaterThan(clicks[1].frequency);
  expect(clicks.slice(2).map((e) => e.frequency)).toEqual(clicks.slice(0, 2).map((e) => e.frequency));
});

test('real one-bar count-in holds cursor, hands off to music and persists without recounting loop wraps', async ({
  page,
}) => {
  await page.addInitScript({ path: path.resolve('scripts/inspect-audio.mjs') });
  await page.addInitScript(() => {
    const allocate = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      AudioContext.prototype.createOscillator = allocate;
      // Let the audio clock advance during the first click's node allocation.
      // Later clicks are still queued ahead on the original count-in grid.
      const until = this.currentTime + 0.04;
      const deadline = performance.now() + 200;
      while (this.currentTime < until && performance.now() < deadline) {
        // The audio clock runs independently of this browser task.
      }
      return allocate.call(this);
    };
  });
  await openDemo(page);
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('240');
  await ensurePlaybackOptions(page);
  const toggle = page.getByRole('button', { name: 'One-measure count-in', exact: true });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await ensureMeasureControls(page);
  await page.getByRole('spinbutton', { name: 'Loop end measure' }).fill('1');
  await page.getByRole('button', { name: 'Loop these measures' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.count-in-status.is-counting')).toBeVisible();
  const start = (await events(page))[0].scheduledAt;
  await clockAfter(page, start + 0.3);
  await expect(page.getByLabel('Playback position', { exact: true })).toHaveValue('0');
  const early = await events(page);
  expect(early.every((event) => event.type === 'square')).toBeTruthy();
  await expect
    .poll(async () => (await events(page)).some((event) => event.type === 'sample'), { timeout: 4000 })
    .toBeTruthy();
  await expect(page.locator('.count-in-status.is-counting')).toBeHidden();
  await clockAfter(page, start + 3.2);
  const all = await events(page);
  const clicks = all.filter((event) => event.type === 'square');
  const firstMusic = all.find((event) => event.type === 'sample')!;
  expect(clicks).toHaveLength(4);
  // The first click can start late. A later click queued in advance tells us
  // where the original audio-clock grid was, rather than when JS caught up.
  const quarterSeconds = 60 / 240;
  const queuedIndex = clicks.findIndex((click, index) => index > 0 && click.scheduledAt > click.observedAt);
  expect(queuedIndex, 'at least one later click was queued in advance').toBeGreaterThan(0);
  const gridStart = clicks[queuedIndex].scheduledAt - queuedIndex * quarterSeconds;
  expect(start - gridStart, 'first click started late after the injected delay').toBeGreaterThan(0.02);
  const firstMusicDelay = firstMusic.scheduledAt - gridStart;
  expect(firstMusicDelay).toBeGreaterThanOrEqual(1 - 1e-7);
  // The handoff runs on a browser timer; allow for a delayed main-thread tick.
  expect(firstMusicDelay).toBeLessThan(1.25);
  await expect.poll(async () => page.evaluate(() => (window as any).__scorecraftAudioRms())).toBeGreaterThan(0.001);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.reload();
  await page
    .getByRole('button', { name: /^Open score: First Light/ })
    .first()
    .click();
  await ensurePlaybackOptions(page);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(page.locator('.count-in-status.is-counting')).toBeHidden();
  await page.screenshot({
    path: `${out}/practice.png`,
    fullPage: true,
    style: '.skip-link{visibility:hidden!important}',
  });
  await writeFile(
    `${out}/count-in-summary.json`,
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        expectedCountSeconds: 1,
        clickCountIncludingTwoLoopWraps: clicks.length,
        firstClickDelay: start - gridStart,
        firstMusicDelay,
        onlyClicksDuringInitialCount: true,
        cursorHeldAtZero: true,
        restoredTogglePaused: true,
        events: all,
      },
      null,
      2,
    ),
  );
});

async function openTwoEndings(page: Page) {
  const title = `Two endings ${Date.now()}`;
  const bar = (side: 'left' | 'right', marks: string) => `<barline location="${side}">${marks}</barline>`;
  const note = (step: string) =>
    `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>`;
  const attributes =
    '<attributes><divisions>1</divisions><time><beats>1</beats><beat-type>4</beat-type></time></attributes>';
  const measures = [
    attributes + '<sound tempo="120"/>' + note('C'),
    bar('left', '<repeat direction="forward"/>') + note('D'),
    note('E'),
    bar('left', '<ending number="1" type="start"/>') +
      note('F') +
      bar('right', '<ending number="1" type="stop"/><repeat direction="backward"/>'),
    bar('left', '<ending number="2" type="start"/>') +
      note('G') +
      bar('right', '<ending number="2" type="discontinue"/>'),
    note('A'),
  ]
    .map((body, i) => `<measure number="${i + 1}">${body}</measure>`)
    .join('');
  const xml = `<score-partwise version="3.1"><work><work-title>${title}</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${measures}</part></score-partwise>`;
  await page.addInitScript({ path: path.resolve('scripts/inspect-audio.mjs') });
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles({
    name: 'two-endings.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(xml),
  });
  await expect(page.locator('.score-heading h2')).toHaveText(title);
  await ensureSoundDetails(page);
  await page.getByLabel('Instrument for all parts').selectOption('synth-pad');
  return xml;
}

async function synthPitches(page: Page) {
  return (await events(page))
    .filter((e) => e.type === 'sine')
    .map((e) => Math.round(69 + 12 * Math.log2(e.frequency / 440)));
}

test('reopening in the second pass stays paused and plays toward the second ending', async ({ page }) => {
  await openTwoEndings(page);
  const position = page.getByLabel('Playback position', { exact: true });
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.click();
  // Wait for the first ending, then the jump back; measure 2 alone would match either pass.
  for (const measure of [4, 2]) {
    await page.waitForFunction((n) => document.querySelector(`[aria-valuetext="Measure ${n} of 6"]`), measure);
  }
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(position).toHaveAttribute('aria-valuetext', 'Measure 2 of 6');
  await expect(page.locator('.library-save-status')).toHaveText('Saved to local library');

  await page.reload();
  await page.getByRole('button', { name: 'Resume practice', exact: true }).click();
  await expect(position).toHaveAttribute('aria-valuetext', 'Measure 2 of 6');
  await expect(play).toBeEnabled();
  expect(await synthPitches(page)).toEqual([]);
  await play.click();
  await expect(position).toHaveAttribute('aria-valuetext', 'End of score');
  expect(await synthPitches(page), 'shared D–E, second ending G, then final A').toEqual([62, 64, 67, 69]);
});

test('first and second endings sound in pass order while excerpts and MusicXML stay written', async ({ page }) => {
  const xml = await openTwoEndings(page);
  const position = page.getByLabel('Playback position', { exact: true });
  const labels = await position.evaluateHandle((slider) => {
    const label = () => slider.getAttribute('aria-valuetext');
    const seen = [label()];
    new MutationObserver(() => {
      if (label() !== seen.at(-1)) seen.push(label());
    }).observe(slider, { attributes: true, attributeFilter: ['aria-valuetext'] });
    return seen;
  });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(position).toHaveAttribute('aria-valuetext', 'End of score');
  const performed = [60, 62, 64, 65, 62, 64, 67, 69];
  expect.soft(await synthPitches(page), 'Web Audio oscillator pitches').toEqual(performed);
  expect
    .soft(await labels.jsonValue(), 'source measures during playback')
    .toEqual([...[1, 2, 3, 4, 2, 3, 5, 6].map((n) => `Measure ${n} of 6`), 'End of score']);

  const midiPitches = async (name: string) =>
    parseMidi((await saveDownload(page, 'MIDI', name)).bytes).tracks.flatMap((track) =>
      track.noteOns.map((n) => n.pitch),
    );
  expect(await midiPitches('endings-full.mid')).toEqual(performed);
  await ensureMeasureControls(page);
  await page.getByRole('spinbutton', { name: 'Loop end measure' }).fill('5');
  await page.getByRole('spinbutton', { name: 'Loop start measure' }).fill('2');
  const range = page.getByLabel('Audio and MIDI export range');
  await range.selectOption('excerpt');
  expect(await midiPitches('endings-excerpt.mid')).toEqual([62, 64, 65, 67]);
  // Import assigns note IDs for corrections. Every other byte, including both brackets, stays intact.
  const source = await saveDownload(page, 'MusicXML', 'endings-original.musicxml');
  expect(source.bytes.toString().replace(/<note id="[^"]+">/g, '<note>')).toBe(xml);
  await range.selectOption('full');
  await page.getByRole('button', { name: 'Follow written repeats', exact: true }).click();
  expect(await midiPitches('endings-straight.mid')).toEqual([60, 62, 64, 65, 67, 69]);
});

test('exporting a repeated source range during count-in neither expands it nor modifies playback', async ({ page }) => {
  await page.addInitScript({ path: path.resolve('scripts/inspect-audio.mjs') });
  await openDemo(page, true);
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('60');
  await ensureMeasureControls(page);
  await page.getByRole('spinbutton', { name: 'Loop end measure' }).fill('3');
  await page.getByRole('spinbutton', { name: 'Loop start measure' }).fill('2');
  await ensureExportDetails(page);
  await page.getByLabel('Audio and MIDI export range').selectOption('excerpt');
  const follows = page.getByRole('button', { name: 'Follow written repeats', exact: true });
  await expect(follows).toHaveAttribute('aria-pressed', 'true');
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'One-measure count-in', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.count-in-status.is-counting')).toBeVisible();
  const excerpt = await saveDownload(page, 'MIDI', 'repeat-excerpt-during-count.mid');
  const clipped = parseMidi(excerpt.bytes);
  expect(clipped.tracks[1].noteOns).toEqual([
    { tick: 0, pitch: 62 },
    { tick: 1920, pitch: 64 },
  ]);
  expect(clipped.tracks.every((track) => track.endTick === 3840)).toBeTruthy();
  await expect(follows).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Loop these measures' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.count-in-status.is-counting')).toBeVisible();
  await expect(page.getByLabel('Playback position', { exact: true })).toHaveValue('0');
  await page.getByRole('button', { name: 'Stop and return to the beginning' }).click();
  await ensureExportDetails(page);
  await page.getByLabel('Audio and MIDI export range').selectOption('full');
  const full = parseMidi((await saveDownload(page, 'MIDI', 'repeat-full.mid')).bytes);
  expect(full.tracks[1].noteOns.map((note) => note.pitch)).toEqual([60, 62, 64, 62, 64, 60]);
  expect(full.tracks[1].endTick).toBe(11520);
  const xml = await saveDownload(page, 'MusicXML', 'repeat-whole.musicxml');
  expect(xml.bytes.toString()).toContain('<repeat');
  expect((await readScore(xml.bytes)).measures).toHaveLength(4);
  await writeFile(
    `${out}/repeat-excerpt-summary.json`,
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        range: [2, 3],
        excerpt: clipped,
        full,
        exportedDuringCount: true,
        countOrClickNotesInMidi: false,
        writtenRepeatAndManualLoopStateUnchanged: true,
        xmlStillWholeWithRepeatNotation: true,
      },
      null,
      2,
    ),
  );
});

test('pause stop and a real tempo edit cancel pending music beyond the old count-in deadline', async ({ page }) => {
  await page.addInitScript({ path: path.resolve('scripts/inspect-audio.mjs') });
  await openDemo(page);
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('240');
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'One-measure count-in', exact: true }).click();
  const checks = [];
  for (const action of ['pause', 'stop', 'tempo']) {
    const before = (await events(page)).length;
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.count-in-status.is-counting')).toBeVisible();
    const started = await audioClock(page);
    await clockAfter(page, started + 0.15);
    if (action === 'pause') await page.getByRole('button', { name: 'Pause', exact: true }).click();
    if (action === 'stop')
      await page.getByRole('button', { name: 'Stop and return to the beginning', exact: true }).click();
    if (action === 'tempo') await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('200');
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await expect(page.locator('.count-in-status.is-counting')).toBeHidden();
    await expect(page.locator('.count-in-status')).toContainText('Count-in canceled');
    await clockAfter(page, started + 1.3);
    const after = (await events(page)).slice(before);
    expect(after.some((event) => event.type === 'sample')).toBeFalsy();
    // The inspector logs start() calls, including clicks canceled before they can sound.
    const canceledBeforeStart = after.filter(
      (event) => event.type === 'square' && event.stoppedAt !== null && event.stoppedAt < event.scheduledAt,
    );
    expect(canceledBeforeStart.length, `${action} stops an already queued click before it sounds`).toBeGreaterThan(0);
    await expect(page.getByLabel('Playback position', { exact: true })).toHaveValue('0');
    checks.push({ action, scheduled: after, canceledBeforeStart: canceledBeforeStart.length, noLateMusic: true });
  }
  await writeFile(
    `${out}/count-cancel-summary.json`,
    JSON.stringify({ testedAt: new Date().toISOString(), checks }, null, 2),
  );
});
