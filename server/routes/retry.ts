import { localizeHealth, reply, responseLocale } from '../messages.js';
import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inspectRecognitionArchive, RecognitionArchiveError } from '../engine.js';
import { assertPlainPath, openOriginal, UnsafePathError } from '../job-files.js';
import { RECOGNITION_REVISION, SHA256, type Job } from '../job-store.js';
import { isPdfPageRange, pdfPageCount } from '../pdf-pages.js';
import { lookupJob, type JobRouteContext } from './context.js';

/**
 * Errors that mean the source job's original or recognition archive cannot be read safely: a missing file,
 * an unsafe path, or an archive that is not a usable Audiveris book. The client gets a 400 with advice to
 * re-upload; anything else is an internal error.
 */
function isUnreadableSource(error: unknown): boolean {
  return (
    (error as NodeJS.ErrnoException).code === 'ENOENT' ||
    error instanceof UnsafePathError ||
    error instanceof RecognitionArchiveError
  );
}

/**
 * Retry a finished PDF job. The cover shortcut can reuse completed sheets from its OMR archive;
 * an explicit physical page range starts from the retained PDF, without relying on the old OMR.
 */
export function createRetryRouter(context: JobRouteContext) {
  const { canonicalRoot, data, maxUploadBytes, engine, store, queue, hooks } = context;
  const router = express.Router();

  router.post('/api/jobs/:id/retry', express.json({ limit: '1kb' }), async (req, res, next) => {
    if (queue.closed) {
      res.status(503).json({ message: reply(res, 'serviceClosing') });
      return;
    }
    const source = lookupJob(store, req, res);
    if (!source) return;
    const cover = req.body?.skipFirstPage === true && Object.keys(req.body).length === 1;
    const pageRange = Object.keys(req.body ?? {}).length === 1 ? req.body?.pageRange : undefined;
    if (!cover && !isPdfPageRange(pageRange)) {
      res.status(400).json({ message: reply(res, 'confirmRetryPages') });
      return;
    }
    if (!['error', 'done'].includes(source.status) || store.deleting.has(source.id)) {
      res.status(409).json({ message: reply(res, 'waitForJob') });
      return;
    }
    let id: string | undefined;
    let releaseRetryReservation: (() => void) | undefined;
    let acquiredGate = false;
    let reserved = false;
    let cleaned = false;
    const retryKey = source.inputSha256 && SHA256.test(source.inputSha256) ? source.inputSha256 : source.id;
    store.pin(source.id);

    async function cleanupRetry() {
      if (cleaned || !id || store.jobs.has(id)) return;
      try {
        const targetDir = await store.directory(id);
        await rm(targetDir, { recursive: true, force: true });
        cleaned = true;
      } catch {
        /* never remove unsafe paths */
      }
    }
    async function abortIfClosed(): Promise<boolean> {
      if (!queue.closed) return false;
      await cleanupRetry();
      res.status(503).json({ message: reply(res, 'serviceClosing') });
      return true;
    }

    try {
      releaseRetryReservation = await queue.retryReservations.reserve(retryKey);
      if (await abortIfClosed()) return;

      if (queue.isFullForRetry()) {
        res.status(429).json({ message: reply(res, 'queueFull') });
        return;
      }
      queue.activeRetries.add(retryKey);
      queue.uploading++;
      acquiredGate = true;
      reserved = true;

      if (hooks.onRetryGate) await hooks.onRetryGate();

      const existing = cover ? await store.findExistingRetry(source, retryKey) : undefined;
      if (existing) {
        if (await abortIfClosed()) return;
        res.status(202).json({
          id: existing.id,
          status: existing.status,
          reused: true,
          skippedPages: [1],
          pageCount: existing.pageCount,
          ...(existing.status === 'done' ? { resultUrl: `/api/jobs/${existing.id}/score` } : {}),
        });
        return;
      }

      const directory = await store.directory(source.id);
      const original = await openOriginal(canonicalRoot, directory);
      if (!original) {
        res.status(404).json({ message: reply(res, 'missingOriginal') });
        return;
      }
      const retryable = original.name.endsWith('.pdf') && original.size <= maxUploadBytes && original.size > 0;
      let bytes: Buffer | undefined;
      try {
        if (retryable) bytes = await original.handle.readFile();
      } finally {
        await original.handle.close();
      }
      // Answer only after the handle is closed: the gate below is then released in the same tick as the
      // response, so a client that retries the moment it reads this 400 is not told the queue is full.
      if (!bytes) {
        res.status(400).json({ message: reply(res, cover ? 'retryPdf' : 'retryRangePdf') });
        return;
      }
      const archivePath = path.join(directory, 'output/input.omr');
      let reuseArchive = false;
      let pageCount: number;
      let revision: string;
      if (pageRange) {
        const count = await pdfPageCount(bytes);
        if (!count) {
          res.status(400).json({ message: reply(res, 'retryRangeCountUnknown') });
          return;
        }
        if (pageRange.end > count) {
          res.status(400).json({ message: reply(res, 'retryRangeBounds', count) });
          return;
        }
        pageCount = count;
        revision = `${RECOGNITION_REVISION}:range=${pageRange.start}-${pageRange.end}`;
      } else {
        await assertPlainPath(canonicalRoot, archivePath);
        const archive = await inspectRecognitionArchive(archivePath);
        pageCount = archive.pageCount;
        revision = `${RECOGNITION_REVISION}:pages=2-${pageCount}`;
        reuseArchive = archive.remainingComplete;
      }
      const pages = { pageCount, ...(pageRange ? { pageRange } : { skippedPages: [1] }) };
      const digest = createHash('sha256').update(bytes).digest('hex');
      const reusable = await store.reusableJob(digest, '.pdf', revision);
      if (reusable) {
        if (await abortIfClosed()) return;
        res.status(202).json({
          id: reusable.id,
          status: reusable.status,
          reused: true,
          ...pages,
          ...(reusable.status === 'done' ? { resultUrl: `/api/jobs/${reusable.id}/score` } : {}),
        });
        return;
      }
      if (hooks.onHealth) await hooks.onHealth();
      const health = localizeHealth(await engine.health(), responseLocale(res));
      if (!health.available) {
        res.status(503).json({ message: health.detail ?? reply(res, 'engineUnavailable') });
        return;
      }
      if (await abortIfClosed()) return;

      id = randomUUID();
      const target = path.join(data, id);
      await mkdir(target, { mode: 0o700 });
      await writeFile(path.join(target, 'input.pdf'), bytes, { mode: 0o600 });
      const job: Job = {
        id,
        status: 'queued',
        createdAt: new Date().toISOString(),
        originalName: source.originalName,
        inputBytes: bytes.length,
        inputSha256: digest,
        inputExtension: '.pdf',
        recognitionRevision: revision,
        ...pages,
        sourceJobId: source.id,
      };
      if (reuseArchive) {
        // The engine may update an OMR during export. Always copy into the NEW job.
        await assertPlainPath(canonicalRoot, archivePath);
        await writeFile(path.join(target, 'recovery.omr'), await readFile(archivePath), { mode: 0o600 });
        job.recoveryArchive = 'recovery.omr';
      }
      if (await abortIfClosed()) return;
      await store.persist(job);
      if (await abortIfClosed()) return;
      store.jobs.set(id, job);
      queue.enqueue(id);
      res.status(202).json({ id, status: 'queued', ...pages });
      void queue.next();
    } catch (error) {
      if (isUnreadableSource(error)) {
        res.status(400).json({ message: reply(res, cover ? 'retryArchive' : 'missingOriginal') });
      } else {
        next(error);
      }
    } finally {
      if (acquiredGate) {
        queue.activeRetries.delete(retryKey);
      }
      releaseRetryReservation?.();
      if (reserved) queue.uploading--;
      store.unpin(source.id);
      await cleanupRetry();
    }
  });

  return router;
}
