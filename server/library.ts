import { localizeMessage, reply, responseLocale, message } from './messages.js';
import express, { type ErrorRequestHandler } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, lstat, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  isValidDocId,
  sanitizeSession,
  UUID_RE,
  type PracticePreview,
  type RecentDocument,
} from '../src/practice/session.js';
import { assertPlainPath, prepareDataRoot } from './job-files.js';

const MAX_XML_BYTES = 8 * 1024 * 1024;
const MAX_JSON_BYTES = 10 * 1024 * 1024;
type SavedDocument = RecentDocument & { updatedAt: number; xmlBytes: number };
class InvalidDocument extends Error {}
class LibraryStatusError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function text(value: unknown, maximum: number, fallback = ''): string {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u001f\u007f]/.test(value))
    throw new InvalidDocument(message('invalidMetadata'));
  return value;
}
function sanitizeSaved(raw: unknown, id: string): RecentDocument {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new InvalidDocument(message('fullScore'));
  const item = raw as Record<string, unknown>;
  if (!isValidDocId(item.id) || item.id.trim().toLowerCase() !== id) throw new InvalidDocument(message('mismatchedId'));
  if (typeof item.xml !== 'string' || !item.xml.trim()) throw new InvalidDocument(message('emptyXml'));
  if (Buffer.byteLength(item.xml, 'utf8') > MAX_XML_BYTES) throw new InvalidDocument(message('xmlSize'));
  if (/<!DOCTYPE|<!ENTITY/i.test(item.xml)) throw new InvalidDocument(message('xmlEntities'));
  if (typeof item.opened !== 'number' || !Number.isFinite(item.opened) || item.opened < 0 || item.opened > 8.64e15)
    throw new InvalidDocument(message('invalidOpened'));
  const session =
    item.session && typeof item.session === 'object' && !Array.isArray(item.session)
      ? (item.session as Record<string, unknown>)
      : {};
  if (Buffer.byteLength(JSON.stringify(session), 'utf8') > 64 * 1024) throw new InvalidDocument(message('sessionSize'));
  const ids = new Set<string>();
  const addId = (value: unknown) => {
    if (
      typeof value === 'string' &&
      value.length > 0 &&
      value.length <= 200 &&
      !/[\u0000-\u001f]/.test(value) &&
      ids.size < 512
    )
      ids.add(value);
  };
  if (Array.isArray(session.muted)) session.muted.slice(0, 512).forEach(addId);
  addId(session.solo);
  if (session.partInstruments && typeof session.partInstruments === 'object' && !Array.isArray(session.partInstruments))
    Object.keys(session.partInstruments).slice(0, 512).forEach(addId);
  // Hydration has no parsed score yet. Preserve bounded settings, then the client
  // re-sanitizes against actual score bounds after opening. Never parse/execute XML here.
  const cleanSession = sanitizeSession(session, {
    tempo: 88,
    totalBeats: 1e9,
    measureCount: 100_000,
    partIds: [...ids],
  });
  const title = text(item.title, 200, message('untitled'));
  const composer = text(item.composer, 200);
  const source = text(item.source, 1024);
  if (item.jobId !== undefined && (typeof item.jobId !== 'string' || !UUID_RE.test(item.jobId)))
    throw new InvalidDocument(message('invalidScanId'));
  return {
    id,
    title,
    composer,
    source,
    opened: item.opened,
    xml: item.xml,
    session: cleanSession,
    ...(typeof item.jobId === 'string' ? { jobId: item.jobId.toLowerCase() } : {}),
  };
}
function metadata(document: SavedDocument) {
  const { id, title, composer, source, jobId, opened, updatedAt, xmlBytes, session } = document;
  const practicePreview: PracticePreview = { tempo: session.tempo };
  if (session.loop) practicePreview.loop = { start: session.loopStart, end: session.loopEnd };
  return { id, title, composer, source, ...(jobId ? { jobId } : {}), opened, updatedAt, xmlBytes, practicePreview };
}
export async function createLibraryRouter(options: { root: string; dataDir?: string }) {
  const prepared = await prepareDataRoot(
    path.resolve(options.root),
    path.resolve(options.dataDir ?? path.join(path.resolve(options.root), '.data/library')),
  );
  const { root, data } = prepared;
  await chmod(data, 0o700);
  const router = express.Router();
  const writes = new Map<string, Promise<unknown>>();
  const filename = (id: string) => path.join(data, `${createHash('sha256').update(id).digest('hex')}.json`);
  async function readSaved(file: string): Promise<SavedDocument> {
    await assertPlainPath(root, file);
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > MAX_JSON_BYTES) throw new InvalidDocument(message('localScoreFile'));
      const raw = JSON.parse(await handle.readFile('utf8')) as Record<string, unknown>;
      if (!isValidDocId(raw.id)) throw new InvalidDocument(message('localScoreId'));
      const id = raw.id.trim().toLowerCase();
      if (file !== filename(id)) throw new InvalidDocument(message('localScoreName'));
      const clean = sanitizeSaved(raw, id);
      if (typeof raw.updatedAt !== 'number' || !Number.isFinite(raw.updatedAt))
        throw new InvalidDocument(message('localScoreTime'));
      return { ...clean, updatedAt: raw.updatedAt, xmlBytes: Buffer.byteLength(clean.xml, 'utf8') };
    } finally {
      await handle.close();
    }
  }
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.get('/', async (_req, res, next) => {
    try {
      await assertPlainPath(root, data);
      const documents: ReturnType<typeof metadata>[] = [];
      for (const entry of await readdir(data, { withFileTypes: true })) {
        if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name)) continue;
        try {
          documents.push(metadata(await readSaved(path.join(data, entry.name))));
        } catch {
          /* damaged/unsafe files are not exposed */
        }
      }
      documents.sort((a, b) => b.opened - a.opened || b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
      res.json({ documents });
    } catch (error) {
      next(error);
    }
  });
  router.get('/:id', async (req, res, next) => {
    if (!isValidDocId(req.params.id)) {
      res.status(400).json({ message: reply(res, 'invalidScoreId') });
      return;
    }
    try {
      const document = await readSaved(filename(req.params.id.trim().toLowerCase()));
      res.setHeader('ETag', `"${document.updatedAt}"`);
      res.json(document);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        res.status(404).json({ message: reply(res, 'scoreNotFound') });
      else next(error);
    }
  });
  router.put('/:id', express.json({ limit: MAX_JSON_BYTES, strict: true }), saveRequest);
  router.patch('/:id/session', express.json({ limit: 128 * 1024, strict: true }), saveRequest);
  async function saveRequest(req: express.Request, res: express.Response, next: express.NextFunction) {
    if (!isValidDocId(req.params.id)) {
      res.status(400).json({ message: reply(res, 'invalidScoreId') });
      return;
    }
    const id = String(req.params.id).trim().toLowerCase();
    const patch = req.method === 'PATCH';
    const ifMatchHeader = req.headers['if-match'];
    try {
      const fullDocument = patch ? undefined : sanitizeSaved(req.body, id);
      if (
        patch &&
        (!req.body ||
          typeof req.body !== 'object' ||
          Array.isArray(req.body) ||
          !Object.hasOwn(req.body, 'session') ||
          !Object.hasOwn(req.body, 'opened') ||
          Object.keys(req.body).some((key) => key !== 'session' && key !== 'opened'))
      )
        throw new InvalidDocument(message('sessionFields'));
      const previous = writes.get(id) ?? Promise.resolve();
      const pending = previous
        .catch(() => {})
        .then(async () => {
          await assertPlainPath(root, data);
          const target = filename(id);
          let exists = false;
          try {
            await assertPlainPath(root, target);
            if (!(await lstat(target)).isFile()) throw new InvalidDocument(message('notScoreFile'));
            exists = true;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
          }
          if (patch && !exists) throw new LibraryStatusError(404, message('saveFullFirst'));
          if (!patch && req.query.createOnly === '1' && exists)
            throw new LibraryStatusError(409, message('existingScore'));
          let existing: SavedDocument | undefined;
          if (exists) {
            existing = await readSaved(target);
            if (ifMatchHeader !== undefined) {
              const expected = ifMatchHeader.replace(/["\s]/g, '');
              if (expected && expected !== '*' && String(existing.updatedAt) !== expected) {
                throw new LibraryStatusError(409, patch ? message('sessionConflict') : message('scoreConflict'));
              }
            }
          }
          const document = patch
            ? sanitizeSaved({ ...existing!, session: req.body.session, opened: req.body.opened }, id)
            : fullDocument!;
          const nextUpdatedAt = existing ? Math.max(Date.now(), existing.updatedAt + 1) : Date.now();
          const saved: SavedDocument = {
            ...document,
            updatedAt: nextUpdatedAt,
            xmlBytes: Buffer.byteLength(document.xml, 'utf8'),
          };
          const temporary = path.join(data, `.${path.basename(target)}.${randomUUID()}.tmp`);
          try {
            await writeFile(temporary, JSON.stringify(saved), { flag: 'wx', mode: 0o600 });
            await assertPlainPath(root, data);
            try {
              await assertPlainPath(root, target);
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            }
            await rename(temporary, target);
          } finally {
            // The exact generated temporary child is the only cleanup target.
            if (path.dirname(temporary) === data)
              try {
                await assertPlainPath(root, temporary);
                await rm(temporary, { force: true });
              } catch {
                /* absent or unsafe: leave untouched */
              }
          }
          return { id, updatedAt: saved.updatedAt, xmlBytes: saved.xmlBytes };
        });
      writes.set(id, pending);
      try {
        const receipt = await pending;
        res.setHeader('ETag', `"${receipt.updatedAt}"`);
        res.json(receipt);
      } finally {
        if (writes.get(id) === pending) writes.delete(id);
      }
    } catch (error) {
      next(error);
    }
  }
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    const status = (error as { status?: number }).status;
    res
      .status(
        error instanceof LibraryStatusError
          ? error.status
          : status === 413
            ? 413
            : error instanceof InvalidDocument || status === 400
              ? 400
              : 500,
      )
      .json({
        message:
          error instanceof LibraryStatusError
            ? localizeMessage(error.message, responseLocale(res))
            : status === 413
              ? reply(res, 'saveLimit')
              : error instanceof InvalidDocument
                ? localizeMessage(error.message, responseLocale(res))
                : status === 400
                  ? reply(res, 'invalidJson')
                  : reply(res, 'libraryFailure'),
      });
  };
  router.use(errors);
  return router;
}
