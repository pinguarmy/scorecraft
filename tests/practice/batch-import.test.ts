import test from 'node:test';
import assert from 'node:assert/strict';
import { QueueFull, importKind, runScanQueue, type ScanStatus } from '../../src/app/batch-import';

/** A fake service with one worker and room for `capacity` waiting or running scans. */
function service(capacity: number, failing: string[] = []) {
  const jobs = new Map<string, { file: string; polls: number }>();
  const order: string[] = [];
  let ids = 0;
  const active = () => [...jobs.values()].filter((job) => job.polls < 2).length;
  return {
    order,
    submit: async (file: string) => {
      if (active() >= capacity) throw new QueueFull();
      if (file === 'broken.pdf') throw new Error('Unreadable upload');
      const id = `job-${++ids}`;
      jobs.set(id, { file, polls: 0 });
      order.push(file);
      return id;
    },
    status: async (id: string): Promise<{ status: ScanStatus; message?: string }> => {
      const job = jobs.get(id)!;
      // Only the oldest unfinished job advances, as with the service's single worker.
      const running = [...jobs.entries()].find(([, item]) => item.polls < 2)?.[0];
      if (running === id) job.polls++;
      if (job.polls < 2) return { status: job.polls ? 'running' : 'queued' };
      return failing.includes(job.file) ? { status: 'error', message: 'Audiveris failed' } : { status: 'done' };
    },
    wait: async () => {},
  };
}

test('import kinds follow the file extension', () => {
  assert.equal(importKind('Hymn.MXL'), 'score');
  assert.equal(importKind('a.musicxml'), 'score');
  assert.equal(importKind('Scan.PDF'), 'scan');
  assert.equal(importKind('photo.jpeg'), 'scan');
  assert.equal(importKind('notes.txt'), 'unsupported');
});

test('every file gets its own scan even when the service holds only a few at a time', async () => {
  const fake = service(2);
  const files = ['1.pdf', '2.pdf', '3.pdf', '4.pdf', '5.pdf', '6.pdf', '7.pdf', '8.pdf'];
  const finished: string[] = [];
  const outcomes = await runScanQueue(files, { ...fake, onFinished: (outcome) => finished.push(outcome.file) });
  assert.deepEqual(fake.order, files);
  assert.deepEqual(
    outcomes.map((outcome) => [outcome.file, outcome.status]),
    files.map((file) => [file, 'done']),
  );
  assert.equal(new Set(outcomes.map((outcome) => outcome.id)).size, files.length);
  assert.deepEqual(finished, files);
});

test('a failed scan or upload is reported without stopping the others', async () => {
  const fake = service(3, ['2.pdf']);
  const progress: string[] = [];
  const outcomes = await runScanQueue(['1.pdf', 'broken.pdf', '2.pdf', '3.pdf'], {
    ...fake,
    onProgress: ({ finished, failed, total }) => progress.push(`${finished}/${total}:${failed}`),
  });
  assert.deepEqual(
    outcomes.map((outcome) => [outcome.file, outcome.status, outcome.message]),
    [
      ['1.pdf', 'done', undefined],
      ['broken.pdf', 'error', 'Unreadable upload'],
      ['2.pdf', 'error', 'Audiveris failed'],
      ['3.pdf', 'done', undefined],
    ],
  );
  assert.equal(progress.at(-1), '4/4:2');
});

test('a full queue with nothing of ours waiting fails that file instead of waiting forever', async () => {
  const outcomes = await runScanQueue(['1.pdf'], {
    submit: async () => {
      throw new QueueFull('The local library is full.');
    },
    status: async () => ({ status: 'done' }),
    wait: async () => {},
  });
  assert.deepEqual(outcomes, [{ file: '1.pdf', status: 'error', message: 'The local library is full.' }]);
});

test('stopping the batch leaves scans already submitted on the service', async () => {
  const controller = new AbortController();
  const fake = service(1);
  const outcomes = await runScanQueue(['1.pdf', '2.pdf'], {
    ...fake,
    signal: controller.signal,
    wait: async () => controller.abort(),
  });
  assert.deepEqual(fake.order, ['1.pdf']);
  assert.deepEqual(outcomes, []);
});
