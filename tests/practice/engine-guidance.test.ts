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
    detail: 'Audiveris 不可用。请运行 npm run setup:omr，或设置 AUDIVERIS_BIN。',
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
  assert.equal(copy.title, '识谱引擎暂不可用');
  assert.equal(copy.description, desktopEngineRecovery);
  assert.equal(copy.showSetup, false);
  assert.match(copy.description, /已附带 Audiveris/);
  assert.match(copy.description, /MusicXML \/ MXL/);
  assert.doesNotMatch(copy.description, /npm|AUDIVERIS_BIN|未安装/);
});

test('desktop loading and connection states keep direct MusicXML import visible', () => {
  const loading = enginePanelCopy({ health: null, healthError: false, desktop: true });
  const disconnected = enginePanelCopy({ health: null, healthError: true, desktop: true });
  assert.equal(loading.title, '正在检查识谱引擎');
  assert.match(loading.description, /MusicXML \/ MXL 可直接打开/);
  assert.equal(disconnected.title, '识谱服务未连接');
  assert.match(disconnected.description, /重启谱间/);
  assert.equal(disconnected.showSetup, false);
});

test('browser status retains source-install guidance and technical detail', () => {
  const copy = enginePanelCopy({ health: unavailableHealth, healthError: false, desktop: false });
  assert.equal(copy.title, 'Audiveris 未安装');
  assert.equal(copy.showSetup, true);
  assert.match(recognitionUnavailableMessage(unavailableHealth, false), /npm run setup:omr/);
  assert.match(recognitionUnavailableMessage(unavailableHealth, false), /AUDIVERIS_BIN/);
});

test('late install errors are rewritten only for desktop recognition failures', () => {
  const message = unavailableHealth.engine.detail!;
  assert.equal(recognitionErrorMessage(message, true), desktopEngineRecovery);
  assert.equal(recognitionErrorMessage(message, false), message);
  assert.equal(recognitionErrorMessage('这份 PDF 没有可识别的五线谱。', true), '这份 PDF 没有可识别的五线谱。');
  assert.equal(recognitionUnavailableMessage(unavailableHealth, true), desktopEngineRecovery);
});
