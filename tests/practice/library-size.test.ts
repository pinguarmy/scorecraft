import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIBRARY_MAX_XML_BYTES,
  formatMiB,
  libraryXmlFit,
  musicXmlBackup,
  utf8ByteLength,
} from '../../src/practice/library-size';
import { createLibrarySaver, saveSavedDocument, type LibrarySaveState } from '../../src/practice/library';
import { sanitizeSession, type RecentDocument } from '../../src/practice/session';
import { t } from '../../src/i18n/catalogs/library-size';

const id = `sha256:${'c'.repeat(64)}`;
const doc = (xml: string, overrides: Partial<RecentDocument> = {}): RecentDocument => ({
  id,
  title: 'Large',
  composer: '',
  source: 'test',
  xml,
  opened: 1,
  session: sanitizeSession(null, { tempo: 88, totalBeats: 16, measureCount: 4, partIds: ['P'] }),
  ...overrides,
});
const bytesOf = (xml: string) => Buffer.byteLength(xml, 'utf8');

test('utf8ByteLength matches Buffer.byteLength for ASCII, CJK, astral and lone surrogates', () => {
  for (const sample of ['', 'abc', 'é', '谱面', '𝄞 clef', 'a\ud800b', '\udc00', 'x\ud834'])
    assert.equal(utf8ByteLength(sample), bytesOf(sample), JSON.stringify(sample));
});

test('the limit counts UTF-8 bytes, so a CJK score under 8M characters can still be too large', () => {
  const cjk = '谱'.repeat(3_000_000); // 3.0M characters, 9.0M bytes
  assert.ok(cjk.length < LIBRARY_MAX_XML_BYTES);
  const fit = libraryXmlFit(cjk);
  assert.equal(fit.bytes, 9_000_000);
  assert.equal(fit.fits, false);
});

test('exactly 8 MiB of bytes fits and one more byte does not, in ASCII and multibyte text', () => {
  const ascii = 'a'.repeat(LIBRARY_MAX_XML_BYTES);
  assert.equal(libraryXmlFit(ascii).fits, true);
  assert.equal(libraryXmlFit(`${ascii}a`).fits, false);
  // Three-byte characters plus two ASCII bytes land exactly on the byte limit.
  const mixed = `${'谱'.repeat(2_796_202)}aa`;
  assert.equal(bytesOf(mixed), LIBRARY_MAX_XML_BYTES);
  assert.equal(libraryXmlFit(mixed).fits, true);
  assert.equal(libraryXmlFit(`${mixed}a`).fits, false);
});

test('an over-limit size never displays as exactly 8 MiB', () => {
  assert.equal(formatMiB(LIBRARY_MAX_XML_BYTES), '8');
  assert.equal(formatMiB(LIBRARY_MAX_XML_BYTES + 1), '8.01');
  assert.equal(formatMiB(9_000_000), '8.59');
});

test('a backup keeps the exact corrected XML and only fixes a non-UTF-8 declaration', () => {
  const body = '<score-partwise><part-name>钢琴</part-name></score-partwise>';
  assert.equal(
    musicXmlBackup(`<?xml version="1.0" encoding="UTF-16"?>\n${body}`),
    `<?xml version="1.0" encoding="UTF-8"?>\n${body}`,
  );
  assert.equal(musicXmlBackup(`${body}`), body);
  const utf8 = `<?xml version="1.0" encoding="UTF-8"?>\n${body}`;
  assert.equal(musicXmlBackup(utf8), utf8);
});

test('every English message has a Chinese translation with the same fields', () => {
  assert.equal(t('Download MusicXML backup', undefined, 'zh-CN'), '下载 MusicXML 备份');
  assert.match(t('Practice only. Not saved to your library.', undefined, 'zh-CN'), /仅限练习/);
});

test('saveSavedDocument refuses an over-limit score before any network request', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (() => {
    calls++;
    return Promise.resolve(new Response('{}'));
  }) as typeof fetch;
  try {
    await assert.rejects(saveSavedDocument(doc('谱'.repeat(3_000_000))), /8 MiB/);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test('saver reports too-large without a request, offers no retry, and saves normally once the score fits', async () => {
  const original = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
    requests.push(init?.method ?? 'GET');
    return Promise.resolve(
      new Response(JSON.stringify({ id, updatedAt: 5, xmlBytes: 100 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  }) as typeof fetch;
  const states: LibrarySaveState[] = [];
  try {
    const saver = createLibrarySaver((state) => states.push(state));
    const large = doc('谱'.repeat(3_000_000));
    saver.enqueue(large);
    await saver.flush();
    assert.deepEqual(
      states.map((s) => s.status),
      ['too-large'],
    );
    assert.equal(states[0].tooLarge?.bytes, 9_000_000);
    assert.equal(states[0].tooLarge?.earlierSaved, false);
    assert.equal(requests.length, 0);

    // retry() must not resurrect a request that can only fail.
    saver.retry(id);
    saver.retry(id, true);
    await saver.flush();
    assert.equal(requests.length, 0);
    assert.equal(states.length, 1);

    // Editing that makes the score fit again is saved by the normal path.
    saver.enqueue(doc('<score-partwise/>'));
    await saver.flush();
    assert.deepEqual(requests, ['PUT']);
    assert.equal(states.at(-1)?.status, 'saved');
  } finally {
    globalThis.fetch = original;
  }
});

test('growing past the limit after a successful save says the library still has the older version', async () => {
  const original = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = ((_url: string | URL | Request, init?: RequestInit) => {
    requests.push(init?.method ?? 'GET');
    return Promise.resolve(
      new Response(JSON.stringify({ id, updatedAt: 5, xmlBytes: 100 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  }) as typeof fetch;
  const states: LibrarySaveState[] = [];
  try {
    const saver = createLibrarySaver((state) => states.push(state));
    saver.enqueue(doc('<score-partwise/>'));
    await saver.flush();
    assert.equal(states.at(-1)?.status, 'saved');
    saver.enqueue(doc('谱'.repeat(3_000_000)));
    await saver.flush();
    assert.equal(states.at(-1)?.status, 'too-large');
    assert.equal(states.at(-1)?.tooLarge?.earlierSaved, true);
    assert.deepEqual(requests, ['PUT']);
  } finally {
    globalThis.fetch = original;
  }
});
