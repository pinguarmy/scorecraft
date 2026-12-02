import { test, expect, type Page } from './helpers/test';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ensureMeasureControls, ensurePlaybackOptions } from './helpers/workspace';

// Synthetic two-tempo score (4/4, 4 measures):
//   measures 1-2 at 240 BPM (0.25 s per beat), measures 3-4 at 120 BPM (0.5 s per beat).
// The G on beat 6 is tied into measure 3, so one 4-beat note crosses the tempo change.
// Written tempo, beat -> audio seconds:  b < 8 ? b / 4 : 2 + (b - 8) / 2.
const NOTES = [
  { beat: 0, duration: 1 },
  { beat: 1, duration: 1 },
  { beat: 2, duration: 2 },
  { beat: 4, duration: 1 },
  { beat: 5, duration: 1 },
  { beat: 6, duration: 4 },
  { beat: 10, duration: 2 },
  { beat: 12, duration: 1 },
  { beat: 13, duration: 1 },
  { beat: 14, duration: 1 },
  { beat: 15, duration: 1 },
];
const secondsAt = (beat: number) => (beat < 8 ? beat / 4 : 2 + (beat - 8) / 2);
const AHEAD = 0.02; // an event scheduled this far past the audio clock was queued, not clamped to "now"

function twoTempoXml() {
  const note = (step: string, dur: number, tie: 'start' | 'stop' | '' = '') =>
    `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>${dur}</duration>${
      tie ? `<tie type="${tie}"/>` : ''
    }<voice>1</voice>${tie ? `<notations><tied type="${tie}"/></notations>` : ''}</note>`;
  const sound = (bpm: number) => `<direction><sound tempo="${bpm}"/></direction>`;
  const attributes =
    '<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
  const measures = [
    attributes + sound(240) + note('C', 1) + note('C', 1) + note('D', 2),
    note('E', 1) + note('F', 1) + note('G', 2, 'start'),
    sound(120) + note('G', 2, 'stop') + note('A', 2),
    note('B', 1) + note('B', 1) + note('B', 1) + note('B', 1),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?><!--tempo-${randomUUID()}--><score-partwise version="3.1"><work><work-title>Two Tempi</work-title></work><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${measures
    .map((body, i) => `<measure number="${i + 1}">${body}</measure>`)
    .join('')}</part></score-partwise>`;
}

async function openTwoTempi(page: Page) {
  await page.addInitScript({ path: path.resolve('scripts/inspect-audio.mjs') });
  await page.goto('/');
  await page.getByLabel('Import score file').setInputFiles({
    name: 'two-tempi.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(twoTempoXml()),
  });
  await expect(page.locator('.score-heading h2')).toHaveText('Two Tempi');
  await expect(page.locator('#tempo')).toHaveValue('240');
}

type AudioEvent = {
  type: string;
  scheduledAt: number;
  observedAt: number;
  stoppedAt: number | null;
  rate?: number;
  offset?: number;
};
const audioEvents = (page: Page) => page.evaluate(() => (window as any).__scorecraftAudio.events as AudioEvent[]);
const clicksOf = (all: AudioEvent[]) => all.filter((e) => e.type === 'square');
const notesOf = (all: AudioEvent[]) => all.filter((e) => e.type === 'sample');
const queued = (e: AudioEvent) => e.scheduledAt > e.observedAt + AHEAD;
const position = async (page: Page) => Number(await page.locator('#score-position').inputValue());
async function seek(page: Page, beat: number) {
  await page.locator('#score-position').evaluate((input: HTMLInputElement, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(value));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, beat);
}

/** Beats per audio second, from (audio clock, position) pairs read at the same instant inside the page. */
async function playbackRate(page: Page, ms: number) {
  const points = await page.evaluate(async (duration) => {
    const context = (window as any).__scorecraftAudio.contexts[0] as AudioContext;
    const input = document.querySelector('#score-position') as HTMLInputElement;
    const out: [number, number][] = [];
    const end = performance.now() + duration;
    while (performance.now() < end) {
      out.push([context.currentTime, Number(input.value)]);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    return out;
  }, ms);
  const n = points.length;
  const mx = points.reduce((s, p) => s + p[0], 0) / n;
  const my = points.reduce((s, p) => s + p[1], 0) / n;
  return points.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / points.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
}

test('notes, a tie across the change, lookahead and metronome follow the written tempo', async ({ page }) => {
  await openTwoTempi(page);
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: /Metronome/ }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => notesOf(await audioEvents(page)).length, { timeout: 12_000 }).toBe(NOTES.length);
  await expect.poll(async () => clicksOf(await audioEvents(page)).length, { timeout: 12_000 }).toBe(16);
  const all = await audioEvents(page);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const notes = notesOf(all).map((event, i) => ({ ...NOTES[i], event }));
  const clicks = clicksOf(all).map((event, beat) => ({ beat, duration: 0, event }));
  const timed = [...notes, ...clicks];

  // Every event queued ahead of the clock sits on one grid at the written tempo (0.25 s, then 0.5 s per beat).
  const ahead = timed.filter(({ event }) => queued(event));
  expect(ahead.length).toBeGreaterThan(8);
  const origin = ahead[ahead.length - 1].event.scheduledAt - secondsAt(ahead[ahead.length - 1].beat);
  for (const { beat, event } of ahead) expect(event.scheduledAt - origin).toBeCloseTo(secondsAt(beat), 1);
  // Lookahead is in audio seconds. One frozen at the first tempo would run 1.3 s ahead in the slower section.
  for (const { event } of timed) expect(event.scheduledAt - event.observedAt).toBeLessThan(0.8);

  // What remains of a note after its written length is the fixed release tail.
  const tails = notes
    .filter(({ event }) => queued(event))
    .map(
      ({ beat, duration, event }) =>
        event.stoppedAt! - event.scheduledAt - (secondsAt(beat + duration) - secondsAt(beat)),
    );
  expect(tails.length).toBeGreaterThan(3);
  for (const tail of tails) {
    expect(tail).toBeGreaterThan(0.3);
    expect(tail).toBeLessThan(0.6);
    expect(tail).toBeCloseTo(tails[0], 1);
  }
  // Beats 6 -> 8 at 240 BPM (0.5 s) plus 8 -> 10 at 120 BPM (1 s): not 1 s or 2 s flat.
  const tied = notes.find(({ beat }) => beat === 6)!.event;
  expect(tied.stoppedAt! - tied.scheduledAt - tails[0]).toBeCloseTo(1.5, 1);
});

test('a second-section loop with count-in enters at the written tempo there and keeps loop timing', async ({
  page,
}) => {
  await openTwoTempi(page);
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'One-measure count-in', exact: true }).click();
  await ensureMeasureControls(page);
  await page.getByRole('spinbutton', { name: 'Loop start measure' }).fill('3');
  await page.getByRole('spinbutton', { name: 'Loop end measure' }).fill('4');
  await page.getByRole('button', { name: 'Loop these measures' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.count-in-status.is-counting')).toBeVisible();
  // One pass is the tied G, the A and four B: seven notes in 8 beats at 120 BPM (4 s). Wait for the second A.
  await expect.poll(async () => notesOf(await audioEvents(page)).length, { timeout: 16_000 }).toBeGreaterThanOrEqual(8);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const all = await audioEvents(page);
  const clicks = clicksOf(all);
  const notes = notesOf(all);
  // The count-in is a single bar at the opening of the loop, not repeated on the wrap.
  expect(clicks).toHaveLength(4);

  // Clicks sit on a 0.5 s grid (120 BPM), not the first section's 0.25 s.
  const lateStart = clicks.map((event, i) => ({ event, i })).filter(({ event }) => queued(event));
  expect(lateStart.length).toBeGreaterThan(1);
  const last = lateStart[lateStart.length - 1];
  const countStart = last.event.scheduledAt - last.i * 0.5;
  for (const { event, i } of lateStart) expect(event.scheduledAt - countStart).toBeCloseTo(i * 0.5, 1);
  // The music begins when the 2 s bar ends.
  expect(notes[0].scheduledAt - countStart).toBeGreaterThanOrEqual(2 - 0.02);
  expect(notes[0].scheduledAt - countStart).toBeLessThan(2.3);
  // Entering at beat 8, the G from beat 6 is already 0.5 s in (2 beats at 240) and has 1 s left (2 beats at 120).
  const sustain = notes[0];
  expect(sustain.offset! / sustain.rate!).toBeCloseTo(0.5, 1);
  const remaining = sustain.stoppedAt! - sustain.scheduledAt;
  expect(remaining).toBeGreaterThan(1.0);
  expect(remaining).toBeLessThan(1.6);
  // One pass is the G, the A and four B; the A is one 4 s loop later.
  expect(notes[7].scheduledAt - notes[1].scheduledAt).toBeCloseTo(4, 1);
});

test('adjusted practice tempo scales every written tempo; pause, resume and seek use the right section rate', async ({
  page,
}) => {
  await openTwoTempi(page);
  await page.locator('#tempo').fill('120');
  await page.locator('#tempo').press('Enter');
  await expect(page.locator('#tempo')).toHaveValue('120');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => (await audioEvents(page)).length, { timeout: 8000 }).toBeGreaterThan(0);

  // Written 240 at half speed: 120 BPM, 2 beats per second.
  const opening = await playbackRate(page, 900);
  expect(opening).toBeGreaterThan(1.7);
  expect(opening).toBeLessThan(2.3);

  // Seeking into the second section while playing: written 120 at half speed, 1 beat per second.
  await seek(page, 9);
  await expect.poll(() => position(page)).toBeGreaterThan(8.9);
  const second = await playbackRate(page, 1000);
  expect(second).toBeGreaterThan(0.8);
  expect(second).toBeLessThan(1.2);

  // Pause freezes the position; resume continues from it at the same rate.
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const paused = await position(page);
  await page.waitForTimeout(500);
  expect(await position(page)).toBe(paused);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => (await position(page)) > paused + 0.1).toBeTruthy();
  const resumed = await playbackRate(page, 1000);
  expect(resumed).toBeGreaterThan(0.8);
  expect(resumed).toBeLessThan(1.2);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();

  // Back across the change: the first section's faster rate returns.
  await seek(page, 4);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => (await position(page)) > 4.3).toBeTruthy();
  const back = await playbackRate(page, 800);
  expect(back).toBeGreaterThan(1.7);
  expect(back).toBeLessThan(2.3);
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
});
