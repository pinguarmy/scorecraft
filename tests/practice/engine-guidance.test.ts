import test from 'node:test';
import assert from 'node:assert/strict';
import type { Health } from '../../src/api/scorecraft';
import {
  desktopEngineRecovery,
  enginePanelCopy,
  isDesktopApp,
  recognitionErrorMessage,
  recognitionUnavailableMessage,
} from '../../src/app/engine-guidance';

const unavailableHealth: Health = {
  ok: true,
  engine: {
    available: false,
    name: 'Audiveris',
    detail: 'Audiveris is unavailable. Run npm run setup:omr or set AUDIVERIS_BIN.',
  },
  limits: { maxUploadBytes: 20 * 1024 * 1024 },
};

test('only the stable desktop protocol selects desktop guidance', () => {
  assert.equal(isDesktopApp('scorecraft:'), true);
  assert.equal(isDesktopApp('http:'), false);
  assert.equal(isDesktopApp('https:'), false);
});

test('desktop engine status explains the shipped engine without terminal instructions', () => {
  const copy = enginePanelCopy({ health: unavailableHealth, healthError: false, desktop: true });
  assert.equal(copy.title, 'Recognition engine unavailable');
  assert.equal(copy.description, desktopEngineRecovery());
  assert.equal(copy.showSetup, false);
  assert.match(copy.description, /Audiveris is included with ScoreCraft/);
  assert.match(copy.description, /open MusicXML and MXL/);
  assert.doesNotMatch(copy.description, /npm|AUDIVERIS_BIN|not installed/i);
});

test('desktop loading and connection states keep direct MusicXML import visible', () => {
  const loading = enginePanelCopy({ health: null, healthError: false, desktop: true });
  const disconnected = enginePanelCopy({ health: null, healthError: true, desktop: true });
  assert.equal(loading.title, 'Checking the recognition engine');
  assert.match(loading.description, /open MusicXML and MXL files now/);
  assert.equal(disconnected.title, 'Recognition service disconnected');
  assert.match(disconnected.description, /restart ScoreCraft/i);
  assert.equal(disconnected.showSetup, false);
});

test('browser status retains source-install guidance and technical detail', () => {
  const copy = enginePanelCopy({ health: unavailableHealth, healthError: false, desktop: false });
  assert.equal(copy.title, 'Audiveris is not installed');
  assert.equal(copy.showSetup, true);
  assert.match(recognitionUnavailableMessage(unavailableHealth, false), /npm run setup:omr/);
  assert.match(recognitionUnavailableMessage(unavailableHealth, false), /AUDIVERIS_BIN/);
});

test('late install errors are rewritten only for desktop recognition failures', () => {
  const message = unavailableHealth.engine.detail!;
  assert.equal(recognitionErrorMessage(message, true), desktopEngineRecovery());
  assert.equal(recognitionErrorMessage(message, false), message);
  const noStaff = 'No recognizable staff lines in this PDF.';
  assert.equal(recognitionErrorMessage(noStaff, true), noStaff);
  assert.equal(recognitionUnavailableMessage(unavailableHealth, true), desktopEngineRecovery());
});
