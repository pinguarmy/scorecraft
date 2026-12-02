import { test, expect } from './helpers/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ensureExportDetails, ensureMeasureControls, ensurePlaybackOptions } from './helpers/workspace';

const out = 'evidence/v0.4';
async function prepare(page: any) {
  await page.addInitScript({ path: path.resolve('scripts/inspect-audio.mjs') });
  await page.goto('/');
  await page.getByRole('button', { name: /Try a sample score/ }).click();
  await expect(page.locator('.score-paper svg').first()).toBeVisible();
}
test.beforeAll(async () => {
  await mkdir(out, { recursive: true });
});

test('live playback and downloaded WAV use local stereo piano recordings, never triangle notes', async ({
  page,
  baseURL,
}) => {
  const remote: string[] = [];
  const sampleRequests: string[] = [];
  const appOrigin = new URL(baseURL ?? 'http://127.0.0.1:4381').origin;
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== appOrigin) remote.push(request.url());
    if (request.url().endsWith('.mp3')) sampleRequests.push(request.url());
  });
  await prepare(page);
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('120');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 20000 });
  await expect
    .poll(async () =>
      page.evaluate(
        () => (window as any).__scorecraftAudio.events.filter((e: any) => e.type === 'sample' && !e.offline).length,
      ),
    )
    .toBeGreaterThan(0);
  await expect.poll(async () => page.evaluate(() => (window as any).__scorecraftAudioRms())).toBeGreaterThan(0.001);
  const live = await page.evaluate(() => ({
    events: (window as any).__scorecraftAudio.events,
    rms: (window as any).__scorecraftAudioRms(),
  }));
  expect(live.events.some((e: any) => e.type === 'triangle' || e.type === 'sine')).toBeFalsy();
  expect(
    live.events.filter((e: any) => e.type === 'sample').every((e: any) => e.channels === 2 && e.duration > 1),
  ).toBeTruthy();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await ensureMeasureControls(page);
  await page.getByRole('spinbutton', { name: 'Loop end measure' }).fill('4');
  await page.getByRole('spinbutton', { name: 'Loop start measure' }).fill('3');
  await ensureExportDetails(page);
  await page.getByLabel('Audio and MIDI export range').selectOption('excerpt');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: /^WAV/ }).click();
  const downloaded = await pending;
  await downloaded.saveAs(`${out}/piano-excerpt.wav`);
  const wav = await readFile(`${out}/piano-excerpt.wav`);
  expect(wav.subarray(0, 4).toString()).toBe('RIFF');
  const channels = wav.readUInt16LE(22);
  const rate = wav.readUInt32LE(24);
  const seconds = wav.readUInt32LE(40) / 2 / channels / rate;
  expect(channels).toBe(2);
  expect(rate).toBe(44100);
  expect(seconds).toBeCloseTo(4.5, 3);
  let sum = 0;
  let peak = 0;
  let stereoDifference = 0;
  for (let i = 44; i + 3 < wav.length; i += 4) {
    const l = wav.readInt16LE(i) / 32768;
    const r = wav.readInt16LE(i + 2) / 32768;
    sum += l * l + r * r;
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    stereoDifference += Math.abs(l - r);
  }
  const rms = Math.sqrt(sum / ((wav.length - 44) / 2));
  expect(rms).toBeGreaterThan(0.001);
  expect(peak).toBeLessThanOrEqual(1);
  expect(stereoDifference).toBeGreaterThan(1);
  const offline = await page.evaluate(() => (window as any).__scorecraftAudio.events.filter((e: any) => e.offline));
  expect(offline.length).toBeGreaterThan(0);
  expect(offline.every((e: any) => e.type === 'sample')).toBeTruthy();
  expect(new Set(sampleRequests).size).toBe(30);
  expect(remote).toEqual([]);
  await page.screenshot({
    path: `${out}/piano-workspace.png`,
    fullPage: true,
    style: '.skip-link{visibility:hidden!important}',
  });
  await writeFile(
    `${out}/piano-summary.json`,
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        sampleFiles: new Set(sampleRequests).size,
        remoteRequests: remote,
        live,
        wav: { channels, rate, seconds, rms, peak, stereoDifference, bytes: wav.length },
        offlineSampleSources: offline.length,
        physicalSpeakerListening: 'not measured; actual recorded sample provenance and digital output verified',
      },
      null,
      2,
    ),
  );
});

test('sample failure is visible and retry works, cancelling slow load never starts music', async ({ page }) => {
  let fail = true;
  await page.route('**/audio/piano/*.mp3', async (route) => {
    if (fail) await route.abort('failed');
    else await route.continue();
  });
  await prepare(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.audio-status.error')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__scorecraftAudio.events.length)).toBe(0);
  fail = false;
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.unroute('**/audio/piano/*.mp3');
  await page.reload();
  await page
    .getByRole('button', { name: /^Open score: First Light/ })
    .first()
    .click();
  await expect(page.locator('.score-paper svg').first()).toBeVisible();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/audio/piano/*.mp3', async (route) => {
    await gate;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Cancel sound loading', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel loading', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  const completed = page.waitForResponse((response) => response.url().endsWith('/C8.mp3'));
  release();
  await completed;
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as any).__scorecraftAudio.events.length)).toBe(0);
  await page.unroute('**/audio/piano/*.mp3');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible({ timeout: 20000 });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await writeFile(
    `${out}/sample-errors-summary.json`,
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        failedLoadVisible: true,
        retryStartsRecordedPiano: true,
        cancelledLoadHasNoLateStart: true,
        noOscillatorFallback: true,
      },
      null,
      2,
    ),
  );
});

test('count-in remains clicks only, followed by sample sources and correct notation cursor', async ({ page }) => {
  await prepare(page);
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('240');
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'One-measure count-in', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.count-in-status.is-counting')).toBeVisible({ timeout: 20000 });
  await expect(page.getByLabel('Playback position', { exact: true })).toHaveValue('0');
  await expect
    .poll(async () =>
      page.evaluate(() => (window as any).__scorecraftAudio.events.filter((e: any) => e.type === 'sample').length),
    )
    .toBeGreaterThan(0);
  const events = await page.evaluate(
    () =>
      (
        window as Window & {
          __scorecraftAudio?: { events: { type: string; scheduledAt: number; observedAt: number }[] };
        }
      ).__scorecraftAudio!.events,
  );
  const clicks = events.filter((event) => event.type === 'square');
  const firstSample = events.find((event) => event.type === 'sample')!;
  expect(clicks).toHaveLength(4);
  // Use a click queued in advance: the first oscillator can start late.
  const queuedIndex = clicks.findIndex((click, index) => index > 0 && click.scheduledAt > click.observedAt);
  expect(queuedIndex, 'at least one later click was queued in advance').toBeGreaterThan(0);
  const gridStart = clicks[queuedIndex].scheduledAt - (queuedIndex * 60) / 240;
  const sampleDelay = firstSample.scheduledAt - gridStart;
  expect(sampleDelay).toBeGreaterThanOrEqual(1 - 1e-7);
  expect(events.some((event) => event.type === 'triangle')).toBeFalsy();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await writeFile(
    `${out}/sample-count-in-summary.json`,
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        countClicks: clicks.length,
        sampleDelay,
        noTriangle: true,
      },
      null,
      2,
    ),
  );
});

type CountInStall = { start: number; end: number; rms: number };
type CountInBrowser = Window & {
  __scorecraftAudioRms?: () => number;
  __scorecraftAudio?: { events: { type: string; scheduledAt: number; observedAt: number }[] };
  __countInStall?: CountInStall;
};

type AudioProbe = typeof window & {
  __scorecraftAudio: {
    contexts: AudioContext[];
    meters: AnalyserNode[];
    events: { scheduledAt: number; stoppedAt: number | null }[];
  };
  __scorecraftAudioRms: () => number;
};

test('an external audio suspension saves the beat and stays silent until Play', async ({ page }) => {
  await prepare(page);
  const play = page.getByRole('button', { name: 'Play', exact: true });
  const slider = page.getByRole('slider', { name: 'Playback position' });
  await page.getByRole('button', { name: 'Next measure', exact: true }).click();
  await expect(slider).toHaveValue('4');
  await expect(page.locator('.library-save-status')).toHaveText('Saved to local library');
  const id = await page.evaluate(() => localStorage.getItem('scorecraft.last-open.v1'));
  expect(id).toBeTruthy();
  await play.click();
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(4.5);
  await page.waitForFunction(() => {
    const { contexts, events } = (window as AudioProbe).__scorecraftAudio;
    return events.some((event) => event.scheduledAt > contexts[0].currentTime + 0.2);
  });
  const { time, queued } = await page.evaluate(async () => {
    const { contexts, events } = (window as AudioProbe).__scorecraftAudio;
    const context = contexts[0];
    await context.suspend();
    return { time: context.currentTime, queued: events.filter((e) => e.scheduledAt > context.currentTime).length };
  });
  expect(queued, 'the lookahead already queued a future note').toBeGreaterThan(0);
  await expect(play).toBeVisible();
  const paused = Number(await slider.inputValue());
  expect(paused).toBeGreaterThan(4.5);
  await expect
    .poll(async () => {
      const doc = await page.request.get(`/api/library/${encodeURIComponent(id!)}`).then((r) => r.json());
      return doc.session.position;
    })
    .toBeCloseTo(paused, 1);

  const audio = await page.evaluate(async (time) => {
    const probe = window as AudioProbe;
    const { contexts, events } = probe.__scorecraftAudio;
    const context = contexts[0];
    const stillScheduled = events.filter((event) => event.stoppedAt === null || event.stoppedAt > time).length;
    const count = events.length;
    await context.resume(); // Only the browser recovers; nobody pressed Play.
    let peakRms = 0;
    while (context.currentTime < time + 0.85) {
      await new Promise(requestAnimationFrame);
      // Let the analyser's pre-suspension samples drain first.
      if (context.currentTime > time + 0.06) peakRms = Math.max(peakRms, probe.__scorecraftAudioRms());
    }
    return { stillScheduled, newNotes: events.length - count, peakRms };
  }, time);
  expect(audio).toEqual({ stillScheduled: 0, newNotes: 0, peakRms: 0 });
  await expect(slider).toHaveValue(String(paused));
  await play.click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  expect(Number(await slider.inputValue())).toBeGreaterThanOrEqual(paused);
  await expect
    .poll(async () => page.evaluate(() => (window as AudioProbe).__scorecraftAudioRms()))
    .toBeGreaterThan(0.001);
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(paused);
});

test('an external audio suspension cancels a count-in at its starting measure', async ({ page }) => {
  await prepare(page);
  await page.getByRole('button', { name: 'Next measure', exact: true }).click();
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'One-measure count-in', exact: true }).click();
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.click();
  const counting = page.locator('.count-in-status.is-counting');
  await expect(counting).toBeVisible();
  await page.evaluate(() => (window as AudioProbe).__scorecraftAudio.contexts[0].suspend());
  await expect(play).toBeVisible();
  await expect(counting).toBeHidden();
  await expect(page.getByRole('slider', { name: 'Playback position' })).toHaveValue('4');
  await play.click(); // Play can also recover a still-suspended context.
  await expect(counting).toBeVisible();
});

test('an external audio suspension cancels pending instrument loading', async ({ page }) => {
  await prepare(page);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/audio/piano/*.mp3', async (route) => {
    await gate;
    await route.continue();
  });
  const play = page.getByRole('button', { name: 'Play', exact: true });
  const fetching = page.waitForRequest('**/audio/piano/*.mp3');
  await play.click();
  await fetching;
  await page.evaluate(() => ((window as AudioProbe).__scorecraftAudio.meters[0].context as AudioContext).suspend());
  await expect(play).toBeVisible();
  await page.evaluate(() => ((window as AudioProbe).__scorecraftAudio.meters[0].context as AudioContext).resume());
  const lastSample = page.waitForResponse('**/audio/piano/C8.mp3');
  release();
  await (await lastSample).finished();
  await expect(play).toBeVisible();
  expect(await page.evaluate(() => (window as AudioProbe).__scorecraftAudio.events.length)).toBe(0);
  await play.click();
  await expect
    .poll(async () => page.evaluate(() => (window as AudioProbe).__scorecraftAudioRms()))
    .toBeGreaterThan(0.001);
});

test('the fourth count-in click plays through a short main-thread stall', async ({ page }) => {
  await prepare(page);
  await page.evaluate(() => {
    const browser = window as CountInBrowser;
    const nativeStart = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when = 0) {
      nativeStart.call(this, when);
      if (this.type !== 'square') return;
      OscillatorNode.prototype.start = nativeStart;
      const context = this.context;
      const timer = setInterval(() => {
        if (context.currentTime < when + 0.55) return;
        clearInterval(timer);
        const start = context.currentTime - when;
        const deadline = performance.now() + 1000;
        // Block JS across the old scheduling window (0.63s–0.775s), not the audio clock.
        while (context.currentTime < when + 0.79 && performance.now() < deadline) {
          // Wait for the audio thread to reach the fourth click.
        }
        browser.__countInStall = { start, end: context.currentTime - when, rms: browser.__scorecraftAudioRms!() };
      }, 5);
    };
  });
  await page.getByRole('spinbutton', { name: 'Tempo', exact: true }).fill('240');
  await ensurePlaybackOptions(page);
  await page.getByRole('button', { name: 'One-measure count-in', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const stall = await page.waitForFunction(() => (window as CountInBrowser).__countInStall);
  const { start, end, rms } = (await stall.jsonValue())!;
  expect(start, 'stall starts before the old scheduling window').toBeLessThan(0.63);
  expect(end, 'stall ends after the maximum late-click tolerance').toBeGreaterThanOrEqual(0.79);
  const clicks = await page.evaluate(() =>
    (window as CountInBrowser).__scorecraftAudio!.events.filter((event) => event.type === 'square'),
  );
  await test.info().attach('count-in-stall.json', {
    body: JSON.stringify({ start, end, rms, clicks }, null, 2),
    contentType: 'application/json',
  });
  expect(clicks).toHaveLength(4);
  // The first click starts immediately and may be a few milliseconds late.
  // Anchor the bar to the next click, which was queued for a future audio time.
  expect(clicks[1].scheduledAt).toBeGreaterThan(clicks[1].observedAt);
  const barStart = clicks[1].scheduledAt - 0.25;
  expect(clicks[0].scheduledAt - barStart).toBeGreaterThanOrEqual(-1e-7);
  expect(clicks[0].scheduledAt - barStart).toBeLessThanOrEqual(0.025);
  for (const [i, click] of clicks.slice(1).entries()) {
    expect(click.scheduledAt - barStart).toBeCloseTo((i + 1) * 0.25, 5);
  }
  expect(clicks[3].observedAt - clicks[0].scheduledAt).toBeLessThan(start);
  expect(rms, 'fourth click was in the digital audio output while JS was blocked').toBeGreaterThan(0.001);
});
