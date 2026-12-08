import { message } from './messages.js';
import { engineMessage, isEngineSkipWarning } from './engine-messages.js';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { inspectRecognitionArchive, type RecognitionEngine, type RecognitionSelection } from './engine.js';
import { safeMessage } from './http-errors.js';
import { assertPlainPath, originalFile } from './job-files.js';
import { MAX_RESULT_BYTES, RESULT_EXTENSION, skipsCover, type Job, type JobStore } from './job-store.js';

/**
 * Serialises work per key: `reserve(key)` waits for the previous holder of the same key to release, then
 * returns this holder's release function. Used so two requests for the same input cannot both miss the
 * dedup lookup and start duplicate recognitions.
 */
export class KeyedReservations {
  private readonly holders = new Map<string, Promise<void>>();

  async reserve(key: string): Promise<() => void> {
    const previous = this.holders.get(key);
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.holders.set(key, current);
    await previous;
    return () => {
      if (this.holders.get(key) === current) this.holders.delete(key);
      release();
    };
  }
}

export type RecognitionQueueOptions = {
  store: JobStore;
  engine: RecognitionEngine;
  maxPending: number;
  maxStored: number;
  maxConcurrentRetries: number;
};

/**
 * Admission control and the recognition queue. It runs as many jobs at once as the engine can take
 * (`engine.concurrency`, one by default).
 *
 * `uploading` counts requests that hold a slot while their input is being received or prepared but not yet
 * queued; it counts against both limits so a burst cannot overshoot them. `activeRetries` holds the retry
 * keys currently being prepared, bounded by `maxConcurrentRetries`. Once `close()` is called no further job
 * is started, and the routes refuse new work.
 */
export class RecognitionQueue {
  readonly pending: string[] = [];
  readonly uploadReservations = new KeyedReservations();
  readonly retryReservations = new KeyedReservations();
  readonly activeRetries = new Set<string>();
  uploading = 0;
  private running = 0;
  private onWorkerStopped?: () => void;
  private closedFlag = false;
  private readonly options: RecognitionQueueOptions;

  constructor(options: RecognitionQueueOptions) {
    this.options = options;
  }

  get closed(): boolean {
    return this.closedFlag;
  }

  close(): void {
    this.closedFlag = true;
  }

  idle(): boolean {
    return this.running === 0 && this.pending.length === 0 && this.uploading === 0;
  }

  /** Wait for the active workers to finish saving their final job state after close(). */
  async workerStopped(): Promise<void> {
    if (this.running === 0) return;
    await new Promise<void>((resolve) => {
      const previous = this.onWorkerStopped;
      this.onWorkerStopped = () => {
        previous?.();
        resolve();
      };
    });
  }

  /** No room for another job: too many queued or in flight, or too many stored. */
  isFull(): boolean {
    const { maxPending, maxStored, store } = this.options;
    return (
      this.pending.length + this.running + this.uploading >= maxPending || store.jobs.size + this.uploading >= maxStored
    );
  }

  /** No room for another retry: as `isFull`, or too many retries being prepared already. */
  isFullForRetry(): boolean {
    return this.activeRetries.size >= this.options.maxConcurrentRetries || this.isFull();
  }

  /** Queue a job that is already persisted and in the store. Call `next()` to start the worker. */
  enqueue(id: string): void {
    this.pending.push(id);
  }

  /** Start queued jobs while the engine has room and the queue is open; each chains to the following job. */
  async next(): Promise<void> {
    const workers: Promise<void>[] = [];
    while (!this.closedFlag && this.running < (this.options.engine.concurrency ?? 1)) {
      const id = this.pending.shift();
      if (!id) break;
      this.running++;
      workers.push(this.work(id));
    }
    await Promise.all(workers);
  }

  private async work(id: string): Promise<void> {
    const { store, engine } = this.options;
    const { canonicalRoot, data } = store;
    const job = store.jobs.get(id)!;
    const directory = path.join(data, id);
    let finished: Job;
    try {
      job.status = 'running';
      job.message = message('running');
      await store.persist(job);
      const input = await originalFile(canonicalRoot, await store.directory(id));
      if (!input) throw new Error(message('lostUpload'));
      let selection: RecognitionSelection | undefined;
      if (skipsCover(job)) {
        selection = { skipFirstPage: true, pageCount: job.pageCount };
        if (job.recoveryArchive === 'recovery.omr') {
          const archive = path.join(directory, 'recovery.omr');
          await assertPlainPath(canonicalRoot, archive);
          if ((await inspectRecognitionArchive(archive)).remainingComplete) selection.archive = archive;
        }
      } else if (job.pageRange) selection = { pageRange: job.pageRange };
      const result = await engine.recognize(input.file, path.join(directory, 'output'), selection);
      const base = await realpath(directory);
      const actual = await realpath(result.file);
      const info = await lstat(result.file);
      if (
        info.isSymbolicLink() ||
        !info.isFile() ||
        !actual.startsWith(base + path.sep) ||
        !RESULT_EXTENSION.test(actual) ||
        info.size > MAX_RESULT_BYTES ||
        info.size === 0
      )
        throw new Error(message('invalidOutput'));
      finished = {
        ...job,
        status: 'done',
        message: message('done'),
        result: path.relative(base, actual),
        resultUrl: `/api/jobs/${id}/score`,
        warnings: result.warnings,
      };
      if (result.autoSkippedCover && result.skippedPages?.length === 1 && result.skippedPages[0] === 1) {
        finished.skippedPages = [1];
        finished.pageCount = result.pageCount;
        finished.autoSkippedCover = true;
        finished.message = message('doneSkip');
      }
      if (selection && 'skipFirstPage' in selection && !result.warnings.some(isEngineSkipWarning)) {
        finished.warnings = [message('skipped', 'en', finished.pageCount), ...result.warnings];
      }
      if (job.pageRange) {
        const { start, end } = job.pageRange;
        finished.warnings = [
          start === end ? engineMessage('selectedPage', start) : engineMessage('selectedRange', `${start}–${end}`),
          ...result.warnings,
        ];
      }
    } catch (error) {
      finished = { ...job, status: 'error', message: safeMessage(error) };
    }
    try {
      // Pollers and deletion must see the job as active until job.json records the outcome.
      await store.persist(finished);
      Object.assign(job, finished);
    } catch {
      job.status = 'error';
      job.message = message('persistFailed');
    } finally {
      this.running--;
      if (this.running === 0) {
        this.onWorkerStopped?.();
        this.onWorkerStopped = undefined;
      }
      void this.next();
    }
  }
}
