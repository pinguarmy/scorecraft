import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAudiverisEngine, describeAudiverisFailure } from '../../server/engine';

const cover = `2026-10-24 INFO [input#1] StepMonitoring | SCALE
2026-10-24 WARN [input#1] Book | Error processing stub org.audiveris.omr.step.StepException: No regularly spaced lines found
java.util.concurrent.ExecutionException: org.audiveris.omr.step.StepException: No regularly spaced lines found
Caused by: org.audiveris.omr.step.StepException: No regularly spaced lines found
2026-10-24 INFO [input#8] StepMonitoring | PAGE
Exception occurred java.lang.Exception: Error in reaching step PAGE`;

test('first page staff failure is explained without blaming clarity or exposing stack', () => {
  const message = describeAudiverisFailure(cover, 1);
  assert.match(message, /page 1/);
  assert.match(message, /cover or blank page/);
  assert.match(message, /no complete result was exported/i);
  assert.doesNotMatch(message, /java\.|\bat |clarity/i);
  assert.match(describeAudiverisFailure(cover.replaceAll('#1', '#3'), 1), /page 3/);
});
test('unknown PAGE and heap failures remain honest and bounded', () => {
  const message = describeAudiverisFailure('java.lang.Exception: Error in reaching step PAGE', 1);
  assert.match(message, /could not analyze the layout or rhythm/);
  assert.match(message, /image clarity is not necessarily the cause/i);
  assert.doesNotMatch(message, /cover/i);
  assert.match(describeAudiverisFailure('Caused by: java.lang.OutOfMemoryError: Java heap space', 1), /out of memory/);
  assert.match(describeAudiverisFailure('unknown exit output', 2), /exit code 2/);
});
test('exit-zero export reports swallowed metronome failures without raw stack', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-engine-warning-'));
  const output = path.join(root, 'output');
  await mkdir(output);
  const bin = path.join(root, 'fake-engine');
  await writeFile(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  try {
    await writeFile(path.join(output, 'score.musicxml'), '<score-partwise/>');
    await writeFile(
      path.join(output, 'input.log'),
      'No beat unit in metronome line\nError visiting MetronomeInter\njava.lang.NullPointerException',
    );
    const result = await createAudiverisEngine({ root, bin }).recognize(path.join(root, 'input.pdf'), output);
    assert(result.warnings.some((warning) => /tempo text or metronome marks/.test(warning)));
    assert(result.warnings.every((warning) => !warning.includes('java.lang')));
  } finally {
    assert(root.startsWith(path.join(os.tmpdir(), 'scorecraft-engine-warning-')));
    await rm(root, { recursive: true, force: true });
  }
});

test('engine reads complete local log rather than stdout tail and rejects outside symlink log', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-engine-error-'));
  const output = path.join(root, 'output');
  await mkdir(output);
  const bin = path.join(root, 'fake-engine');
  await writeFile(bin, '#!/bin/sh\nprintf "Error in reaching step PAGE\\n"\nexit 1\n', { mode: 0o755 });
  try {
    await writeFile(path.join(output, 'input.log'), cover);
    const engine = createAudiverisEngine({ root, bin });
    await assert.rejects(
      engine.recognize(path.join(root, 'input.pdf'), output),
      /no regularly spaced staff lines on page 1/,
    );
    const log = path.resolve(output, 'input.log');
    assert.equal(path.dirname(log), path.resolve(output));
    await rm(log);
    const outside = path.join(root, 'outside.log');
    await writeFile(outside, cover);
    await symlink(outside, log);
    await assert.rejects(
      engine.recognize(path.join(root, 'input.pdf'), output),
      /could not analyze the layout or rhythm/,
    );
  } finally {
    assert(root.startsWith(path.join(os.tmpdir(), 'scorecraft-engine-error-')));
    await rm(root, { recursive: true, force: true });
  }
});
test('a score without a time signature asks for one; a tuplet is not a time signature', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'scorecraft-engine-meter-'));
  const bin = path.join(root, 'fake-engine');
  await writeFile(bin, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const tuplet =
    '<note><time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification></note>';
  const meter = '<attributes><time><beats>4</beats><beat-type>4</beat-type></time></attributes>';
  try {
    const warns = async (name: string, body: string) => {
      const output = path.join(root, name);
      await mkdir(output);
      await writeFile(
        path.join(output, 'score.musicxml'),
        `<score-partwise><part-list><score-part id="P1"><part-name>S</part-name></score-part></part-list><part id="P1"><measure number="1">${body}</measure></part></score-partwise>`,
      );
      const result = await createAudiverisEngine({ root, bin }).recognize(path.join(root, 'input.pdf'), output);
      return result.warnings.some((warning) => /No time signature was recognized/.test(warning));
    };
    assert.equal(await warns('none', tuplet), true);
    assert.equal(await warns('meter', meter + tuplet), false);
  } finally {
    assert(root.startsWith(path.join(os.tmpdir(), 'scorecraft-engine-meter-')));
    await rm(root, { recursive: true, force: true });
  }
});
