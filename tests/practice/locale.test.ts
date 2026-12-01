import assert from 'node:assert/strict';
import test from 'node:test';
import { createTranslator, getLocale, resolveLocale, setLocale, subscribeLocale } from '../../src/i18n/runtime';

test('English is the default for Node, invalid tags, and unsupported system languages', () => {
  assert.equal(getLocale(), 'en');
  for (const tag of ['en', 'en-GB', 'fr-CA', 'zh-Hant', 'zh-TW', 'zh-HK', 'not valid', '', null]) {
    assert.equal(resolveLocale(tag), 'en', String(tag));
  }
  for (const tag of ['zh', 'zh-CN', 'zh-SG', 'zh-Hans', 'zh-Hans-SG', 'ZH-cn']) {
    assert.equal(resolveLocale(tag), 'zh-CN', tag);
  }
});

test('catalogs translate at call time and interpolate parameters without interpreting their contents', () => {
  const t = createTranslator({ 'Open {score} at {beat}': '在第 {beat} 拍打开《{score}》' });
  const params = { score: '{beat} $&', beat: 3 };
  const changes: string[] = [];
  const unsubscribe = subscribeLocale(() => changes.push(getLocale()));
  try {
    assert.equal(t('Open {score} at {beat}', params), 'Open {beat} $& at 3');
    setLocale('zh-CN');
    setLocale('zh-CN');
    assert.equal(t('Open {score} at {beat}', params), '在第 3 拍打开《{beat} $&》');
    assert.equal(t('Open {score} at {beat}', params, 'en'), 'Open {beat} $& at 3');
    assert.equal(t('Close {score}', { score: 'Fugue' }), 'Close Fugue');
    assert.deepEqual(changes, ['zh-CN']);
  } finally {
    unsubscribe();
    setLocale('en');
  }
  assert.deepEqual(changes, ['zh-CN']);
});
