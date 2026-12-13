import { t } from '../i18n/messages';
import { apiFetch } from '../api/scorecraft';
import { isValidDocId, type PracticePreview, type PracticeSession, type RecentDocument } from './session';
import { libraryXmlFit, type LibraryXmlFit } from './library-size';

export type SavedDocumentMetadata = {
  id: string;
  title: string;
  composer: string;
  source: string;
  jobId?: string;
  opened: number;
  updatedAt: number;
  xmlBytes: number;
  practicePreview?: PracticePreview;
};
export type RemoteSavedDocument = Omit<RecentDocument, 'session'> & {
  session: unknown;
  updatedAt?: number;
  xmlBytes?: number;
};
export type SaveReceipt = { id: string; updatedAt: number; xmlBytes: number };
export type LibrarySaveState = {
  id: string;
  /** No retry for 'too-large' (over the library byte limit) or 'preview' (unreadable drafts). */
  status: 'saving' | 'saved' | 'error' | 'conflict' | 'too-large' | 'preview';
  error?: string;
  receipt?: SaveReceipt;
  outboxError?: string;
  /** With 'too-large': exact size and limit in bytes, and whether the library may still hold an
   * earlier, smaller version of this score that lacks the latest changes. */
  tooLarge?: LibraryXmlFit & { earlierSaved: boolean };
};
const endpoint = (id: string) => {
  if (!isValidDocId(id) || id !== id.trim()) throw new Error(t('Invalid score ID.'));
  return `/api/library/${encodeURIComponent(id)}`;
};

export class LibraryConflictError extends Error {}

async function failure(response: Response): Promise<Error> {
  let message = t('Local library request failed (HTTP {status}).', { status: response.status });
  try {
    const body = await response.json();
    if (typeof body?.message === 'string') message = body.message;
  } catch {
    /* A non-JSON server error still has an actionable HTTP status. */
  }
  if (response.status === 409) return new LibraryConflictError(message);
  return new Error(message);
}
async function checked(response: Response) {
  if (!response.ok) throw await failure(response);
  return response.json();
}
function checkXml(xml: unknown): asserts xml is string {
  if (typeof xml !== 'string' || !xml.length || !libraryXmlFit(xml).fits)
    throw new Error(t('The score is empty or exceeds the local library limit of 8 MiB.'));
}

/** Unsaved changes wait in an IndexedDB outbox, so they survive a reload or a closed tab. */
export type OutboxEntry = {
  id: string;
  document: RecentDocument;
  revision: number;
  knownUpdatedAt?: number;
};

const OUTBOX_DB_NAME = 'scorecraft-library-outbox';
const OUTBOX_STORE_NAME = 'pending-documents';

/** Outside a browser (unit tests without a fake IndexedDB) the outbox does nothing. */
const noOutbox = () => typeof indexedDB === 'undefined' && typeof window === 'undefined';

function openOutboxDB(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error(t('IndexedDB is disabled or unsupported in this browser')));
  }
  return new Promise((resolve, reject) => {
    try {
      const request = indexedDB.open(OUTBOX_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(OUTBOX_STORE_NAME)) {
          db.createObjectStore(OUTBOX_STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error(t('Could not open offline storage')));
    } catch (err) {
      reject(err instanceof Error ? err : new Error(t('Could not open offline storage')));
    }
  });
}

const outboxQueues = new Map<string, Promise<unknown>>();

function queueOutboxOp<T>(id: string, op: () => Promise<T>): Promise<T> {
  const previous = outboxQueues.get(id) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(op);
  const cleaned = current.finally(() => {
    if (outboxQueues.get(id) === cleaned) outboxQueues.delete(id);
  });
  cleaned.catch(() => {});
  outboxQueues.set(id, cleaned);
  return current;
}

async function putOutboxEntry(entry: OutboxEntry): Promise<void> {
  if (noOutbox()) return;
  return queueOutboxOp(entry.id, async () => {
    const db = await openOutboxDB();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error(t('Could not write the offline snapshot')));
        tx.onabort = () => reject(tx.error || new Error(t('Writing the offline snapshot was interrupted')));
        tx.objectStore(OUTBOX_STORE_NAME).put(entry);
      });
    } finally {
      db.close();
    }
  });
}

/** Revisions are local to a window. Compare snapshots before clearing another window's edits. */
async function deleteOutboxEntry(id: string, revision: number, expectedDocument: RecentDocument): Promise<void> {
  if (noOutbox()) return;
  return queueOutboxOp(id, async () => {
    const db = await openOutboxDB();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE_NAME, 'readwrite');
        const store = tx.objectStore(OUTBOX_STORE_NAME);
        const getReq = store.get(id);
        getReq.onsuccess = () => {
          const current = getReq.result as OutboxEntry | undefined;
          if (
            current &&
            current.revision <= revision &&
            sameContent(current.document, expectedDocument) &&
            sameSession(current.document, expectedDocument)
          ) {
            store.delete(id);
          }
        };
        getReq.onerror = () => reject(getReq.error || new Error(t('Could not read the local snapshot')));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error(t('Could not remove the local snapshot')));
        tx.onabort = () => reject(tx.error || new Error(t('Removing the local snapshot was interrupted')));
      });
    } finally {
      db.close();
    }
  });
}

export async function getOutboxEntry(id: string): Promise<OutboxEntry | null> {
  if (noOutbox()) return null;
  return queueOutboxOp(id, async () => {
    const db = await openOutboxDB();
    try {
      return await new Promise<OutboxEntry | null>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE_NAME, 'readonly');
        const req = tx.objectStore(OUTBOX_STORE_NAME).get(id);
        req.onsuccess = () => resolve((req.result as OutboxEntry) || null);
        req.onerror = () => reject(req.error || new Error(t('Could not read the local snapshot')));
      });
    } finally {
      db.close();
    }
  });
}

export async function listOutboxEntries(): Promise<OutboxEntry[]> {
  if (noOutbox()) return [];
  const db = await openOutboxDB();
  try {
    return await new Promise<OutboxEntry[]>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE_NAME, 'readonly');
      const req = tx.objectStore(OUTBOX_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as OutboxEntry[]) || []);
      req.onerror = () => reject(req.error || new Error(t('Could not list local snapshots')));
    });
  } finally {
    db.close();
  }
}

export async function listSavedDocuments(): Promise<SavedDocumentMetadata[]> {
  const data = await checked(await apiFetch('/api/library'));
  if (!Array.isArray(data.documents)) throw new Error(t('Invalid local library list.'));
  return data.documents.map((item: SavedDocumentMetadata) => {
    if (!item || !isValidDocId(item.id) || typeof item.title !== 'string' || !Number.isFinite(item.updatedAt))
      throw new Error(t('Invalid local library entry.'));
    return item;
  });
}
export async function getSavedDocument(id: string, signal?: AbortSignal): Promise<RemoteSavedDocument | null> {
  const response = await apiFetch(endpoint(id), { signal });
  if (response.status === 404) return null;
  const item = await checked(response);
  if (
    item.id !== id ||
    typeof item.title !== 'string' ||
    typeof item.composer !== 'string' ||
    typeof item.source !== 'string' ||
    !Number.isFinite(item.opened)
  )
    throw new Error(t('Invalid saved score.'));
  checkXml(item.xml);
  // Session is deliberately untrusted until App has parsed the score and knows its actual bounds.
  return item as RemoteSavedDocument;
}
export async function saveSavedDocument(
  document: RecentDocument,
  createOnly = false,
  ifMatch?: number,
): Promise<SaveReceipt | null> {
  checkXml(document.xml);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (ifMatch !== undefined) headers['If-Match'] = `"${ifMatch}"`;
  const response = await apiFetch(`${endpoint(document.id)}${createOnly ? '?createOnly=1' : ''}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify(document),
  });
  if (createOnly && response.status === 409) return null;
  return checked(response);
}
export async function patchSavedSession(
  id: string,
  session: PracticeSession,
  opened: number,
  ifMatch?: number,
): Promise<SaveReceipt> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (ifMatch !== undefined) headers['If-Match'] = `"${ifMatch}"`;
  return checked(
    await apiFetch(`${endpoint(id)}/session`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ session, opened }),
    }),
  );
}
export async function migrateBrowserDocuments(
  documents: readonly RecentDocument[],
  existingIds: ReadonlySet<string>,
): Promise<void> {
  for (const document of documents) if (!existingIds.has(document.id)) await saveSavedDocument(document, true);
}
function snapshot(document: RecentDocument): RecentDocument {
  return {
    ...document,
    session: {
      ...document.session,
      muted: [...document.session.muted],
      partInstruments: { ...document.session.partInstruments },
    },
  };
}
function sameContent(a: RecentDocument, b: RecentDocument) {
  return (
    a.xml === b.xml && a.title === b.title && a.composer === b.composer && a.source === b.source && a.jobId === b.jobId
  );
}
function sameSession(a: RecentDocument, b: RecentDocument) {
  return a.opened === b.opened && JSON.stringify(a.session) === JSON.stringify(b.session);
}
/** Per-document ordering keeps a slow old request from overwriting newer work.
 * An in-flight write is followed only by the latest queued snapshot. */
export function createLibrarySaver(onState: (state: LibrarySaveState) => void) {
  type Entry = {
    pending?: RecentDocument;
    saved?: RecentDocument;
    running?: Promise<void>;
    failed?: boolean;
    conflict?: boolean;
    /** The pending snapshot is over the library byte limit; nothing is sent until it fits. */
    tooLarge?: boolean;
    receipt?: SaveReceipt;
    knownUpdatedAt?: number;
    revision: number;
    savedRevision?: number;
    outboxError?: string;
  };
  const entries = new Map<string, Entry>();

  function isIdle(entry: Entry): boolean {
    return !entry.pending && !entry.running && !entry.failed && !entry.conflict && !entry.tooLarge;
  }

  async function persistOutbox(id: string, entry: Entry): Promise<void> {
    if (!entry.pending) return;
    try {
      await putOutboxEntry({
        id,
        document: entry.pending,
        revision: entry.revision,
        knownUpdatedAt: entry.knownUpdatedAt,
      });
      entry.outboxError = undefined;
    } catch (error) {
      entry.outboxError = t('Offline backup failed ({detail}). Export a MusicXML copy now.', {
        detail: error instanceof Error ? error.message : String(error),
      });
      // This asynchronous error may arrive after the practice-only status was shown.
      if (entry.tooLarge) blockIfTooLarge(id, entry);
      else if (entry.failed || entry.conflict) {
        onState({
          id,
          status: entry.conflict ? 'conflict' : 'error',
          error: entry.conflict
            ? t('Another window updated this score. The newer version was not overwritten.')
            : t('Could not save to the local library.'),
          outboxError: entry.outboxError,
        });
      }
    }
  }

  function launch(id: string, entry: Entry) {
    if (entry.running || entry.failed || entry.conflict || entry.tooLarge || !entry.pending) return;
    entry.running = (async () => {
      while (entry.pending && !entry.failed && !entry.conflict) {
        if (blockIfTooLarge(id, entry)) break;
        const document = entry.pending;
        const currentRevision = entry.revision;
        entry.pending = undefined;

        if (entry.saved && sameContent(entry.saved, document) && sameSession(entry.saved, document)) {
          entry.savedRevision = currentRevision;
          await settleSaved(id, entry, currentRevision, document);
          continue;
        }

        onState({ id, status: 'saving', outboxError: entry.outboxError });
        try {
          const receipt =
            entry.saved && sameContent(entry.saved, document)
              ? await patchSavedSession(id, document.session, document.opened, entry.knownUpdatedAt)
              : await saveSavedDocument(document, false, entry.knownUpdatedAt);

          entry.saved = document;
          entry.savedRevision = currentRevision;
          entry.receipt = receipt ?? undefined;
          if (receipt?.updatedAt !== undefined) entry.knownUpdatedAt = receipt.updatedAt;
          await settleSaved(id, entry, currentRevision, document);
        } catch (error) {
          entry.pending ??= document;
          if (error instanceof LibraryConflictError) {
            entry.conflict = true;
            onState({ id, status: 'conflict', error: error.message, outboxError: entry.outboxError });
          } else {
            entry.failed = true;
            onState({
              id,
              status: 'error',
              error: error instanceof Error ? error.message : t('Could not save to the local library.'),
              outboxError: entry.outboxError,
            });
          }
        }
      }
    })().finally(() => {
      entry.running = undefined;
      if (entry.pending && !entry.failed && !entry.conflict && !entry.tooLarge) launch(id, entry);
    });
  }

  /** Clear the outbox copy unless a newer snapshot was queued meanwhile, then report the save. */
  async function settleSaved(id: string, entry: Entry, revision: number, document: RecentDocument) {
    if (entry.revision === revision && !entry.pending) {
      try {
        await deleteOutboxEntry(id, revision, document);
      } catch {
        // The library copy is saved even if its offline snapshot cannot be removed.
      }
    }
    if (!entry.pending) onState({ id, status: 'saved', receipt: entry.receipt, outboxError: entry.outboxError });
  }

  /** A request the server must reject is never sent, and no "saving" or retry state is shown for it. */
  function blockIfTooLarge(id: string, entry: Entry): boolean {
    const fit = entry.pending ? libraryXmlFit(entry.pending.xml) : undefined;
    entry.tooLarge = !!fit && !fit.fits;
    if (!fit || fit.fits) return false;
    onState({
      id,
      status: 'too-large',
      tooLarge: { ...fit, earlierSaved: !!entry.saved || entry.knownUpdatedAt !== undefined },
      outboxError: entry.outboxError,
    });
    return true;
  }

  return {
    enqueue(document: RecentDocument): void {
      endpoint(document.id);
      const entry = entries.get(document.id) ?? { revision: 0 };
      // The outbox is shared across tabs. An unchanged score must not replace another tab's draft.
      if (entry.saved && isIdle(entry) && sameContent(entry.saved, document) && sameSession(entry.saved, document))
        return;
      entries.set(document.id, entry);
      entry.revision += 1;
      entry.pending = snapshot(document);
      entry.tooLarge = false;
      entry.failed = false;
      entry.conflict = false;
      void persistOutbox(document.id, entry);
      launch(document.id, entry);
    },

    stage(document: RecentDocument): Promise<void> {
      endpoint(document.id);
      const entry = entries.get(document.id) ?? { revision: 0 };
      entries.set(document.id, entry);
      entry.revision += 1;
      entry.pending = snapshot(document);
      entry.tooLarge = false;
      // A staged edit that no longer fits would only fail again on retry; say so now.
      if (!entry.running) blockIfTooLarge(document.id, entry);
      return persistOutbox(document.id, entry);
    },

    setKnownVersion(id: string, version: number): void {
      const entry = entries.get(id) ?? { revision: 0 };
      entries.set(id, entry);
      entry.knownUpdatedAt = version;
    },

    setSaved(document: RecentDocument, version?: number): void {
      const entry = entries.get(document.id) ?? { revision: 0 };
      entries.set(document.id, entry);
      entry.saved = snapshot(document);
      entry.receipt = undefined;
      if (version !== undefined) {
        entry.knownUpdatedAt = version;
      }
      // Reading a saved copy confirms its status but does not produce a write receipt.
      if (isIdle(entry)) onState({ id: document.id, status: 'saved', outboxError: entry.outboxError });
    },

    async flush(): Promise<void> {
      for (const [id, entry] of entries) launch(id, entry);
      while ([...entries.values()].some((entry) => entry.running))
        await Promise.all([...entries.values()].map((entry) => entry.running));
    },

    retry(id?: string, force = false): void {
      for (const [key, entry] of entries) {
        if (id === undefined || key === id) {
          if (entry.tooLarge) continue;
          entry.failed = false;
          if (force) {
            entry.conflict = false;
            entry.knownUpdatedAt = undefined;
          }
          if (entry.pending) void persistOutbox(key, entry);
          launch(key, entry);
        }
      }
    },
  };
}
