import { t } from '../i18n/catalogs/app';
import { useCallback, useRef, useState } from 'react';
import { isValidDocId, loadDocuments, saveDocuments, upsertDocument } from '../practice/session';
import type { RecentDocument } from '../practice/session';
import {
  createLibrarySaver,
  getOutboxEntry,
  listOutboxEntries,
  listSavedDocuments,
  migrateBrowserDocuments,
} from '../practice/library';
import type { LibrarySaveState, SavedDocumentMetadata } from '../practice/library';
import { libraryXmlFit } from '../practice/library-size';
import type { Notice } from './types';

const LAST_OPEN_KEY = 'scorecraft.last-open.v1';

/** Private browsing can block localStorage. Treat failed reads as empty. */
const browserStorage = {
  getItem(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string) {
    localStorage.setItem(key, value);
  },
};

/**
 * Browser history keeps a few recent scores for quick recovery. The local server hosts
 * the library, and createLibrarySaver queues pending writes through the browser outbox.
 *
 * The saver and open requests share synchronous snapshots and save states so neither
 * reads stale React state after an async operation.
 */
export function useDocumentLibrary(setNotice: (notice: Notice) => void) {
  const [recent, setRecent] = useState<RecentDocument[]>([]);
  const [lastOpenedId, setLastOpenedId] = useState(() => {
    const id = browserStorage.getItem(LAST_OPEN_KEY);
    return isValidDocId(id) && id === id.trim() ? id : null;
  });
  const [sessionReady, setSessionReady] = useState(false);
  const [savedDocuments, setSavedDocuments] = useState<SavedDocumentMetadata[]>([]);
  const [libraryError, setLibraryError] = useState<null | { text: () => string }>(null);
  const [draftStorageError, setDraftStorageError] = useState(false);
  const [saveStates, setSaveStates] = useState<Record<string, LibrarySaveState>>({});
  const recentRef = useRef<RecentDocument[]>([]);
  const hydrationRef = useRef<Promise<RecentDocument[]> | null>(null);
  // After clearing history, do not repopulate it until the user opens another score.
  const historySuppressed = useRef(false);
  const librarySnapshots = useRef(new Map<string, RecentDocument>());
  const libraryStates = useRef(new Map<string, LibrarySaveState>());
  /** The XML a preview opened with, to tell an edited preview from a clean one. */
  const previewBases = useRef(new Map<string, string>());
  const librarySaver = useRef<ReturnType<typeof createLibrarySaver> | null>(null);
  if (!librarySaver.current) {
    librarySaver.current = createLibrarySaver((state) => {
      libraryStates.current.set(state.id, state);
      setSaveStates((previous) => ({ ...previous, [state.id]: state }));
      const snapshot = librarySnapshots.current.get(state.id);
      if (state.status === 'saved' && state.receipt && snapshot) {
        const metadata: SavedDocumentMetadata = {
          id: snapshot.id,
          title: snapshot.title,
          composer: snapshot.composer,
          source: snapshot.source,
          jobId: snapshot.jobId,
          opened: snapshot.opened,
          updatedAt: state.receipt.updatedAt,
          xmlBytes: state.receipt.xmlBytes,
        };
        setSavedDocuments((previous) =>
          [metadata, ...previous.filter((item) => item.id !== state.id)].sort((a, b) => b.updatedAt - a.updatedAt),
        );
      }
    });
  }

  /**
   * Restore browser history and outbox changes, read the library, and migrate legacy
   * history into it. Each open request waits for the same one-time restoration.
   */
  const ensureDocuments = useCallback(() => {
    if (!hydrationRef.current) {
      hydrationRef.current = (async () => {
        let docs: RecentDocument[];
        try {
          docs = await loadDocuments(browserStorage);
        } catch {
          docs = [];
        }
        recentRef.current = docs;
        setRecent(docs);
        const restoreOutbox = async () => {
          const outboxEntries = await listOutboxEntries().catch(() => {
            setDraftStorageError(true);
            return null;
          });
          if (!outboxEntries) return false;
          for (const outboxEntry of outboxEntries) {
            librarySnapshots.current.set(outboxEntry.id, outboxEntry.document);
            if (outboxEntry.knownUpdatedAt !== undefined) {
              librarySaver.current?.setKnownVersion(outboxEntry.id, outboxEntry.knownUpdatedAt);
            }
            // A draft over the library's byte limit can never be saved. Do not offer a retry for it.
            const fit = libraryXmlFit(outboxEntry.document.xml);
            const state: LibrarySaveState = fit.fits
              ? {
                  id: outboxEntry.id,
                  status: 'error',
                  get error() {
                    return t('Your unsaved changes from the last session are still available.');
                  },
                }
              : {
                  id: outboxEntry.id,
                  status: 'too-large',
                  tooLarge: { ...fit, earlierSaved: outboxEntry.knownUpdatedAt !== undefined },
                };
            libraryStates.current.set(outboxEntry.id, state);
            setSaveStates((previous) => ({ ...previous, [outboxEntry.id]: state }));
          }
          return true;
        };
        const [existing, canReadDrafts] = await Promise.all([refreshLibrary(), restoreOutbox()]);
        if (existing && canReadDrafts) {
          try {
            await migrateBrowserDocuments(docs, new Set(existing.map((item) => item.id)));
            if (docs.some((doc) => !existing.some((item) => item.id === doc.id))) await refreshLibrary();
          } catch (error) {
            setLibraryError({
              text: () =>
                t('Could not copy recent scores to the local library: {message}', {
                  message: error instanceof Error ? error.message : String(error),
                }),
            });
          }
        }
        setSessionReady(true);
        return docs;
      })();
    }
    return hydrationRef.current;
  }, []);

  function persistRecent(next: RecentDocument[]) {
    recentRef.current = next;
    setRecent(next);
    if (!saveDocuments(browserStorage, next)) {
      setNotice({
        kind: 'info',
        text: t('Browser storage is full. You can still practice this score. Export it as MusicXML to keep a copy.'),
      });
    }
  }

  /**
   * Stage snapshots after an error or conflict until the user retries; otherwise queue
   * the save. Also cache smaller scores in browser history unless it was cleared.
   */
  function saveDocument(item: RecentDocument) {
    // Track in-memory changes so a slow reopen also respects edits to a preview.
    librarySnapshots.current.set(item.id, item);
    const currentState = libraryStates.current.get(item.id);
    // A preview must never replace a recovered draft or become an autosave later.
    if (currentState?.status === 'preview') return;
    if (currentState?.status === 'error' || currentState?.status === 'conflict') {
      void librarySaver.current?.stage(item);
    } else {
      librarySaver.current?.enqueue(item);
    }
    if (!historySuppressed.current && item.xml.length <= 350_000)
      persistRecent(upsertDocument(recentRef.current, item));
  }

  function clearHistory() {
    historySuppressed.current = true;
    rememberOpened(null);
    persistRecent([]);
    setNotice({
      kind: 'info',
      text: t('Recent history cleared. Your saved scores and archived scans are unchanged.'),
    });
  }

  /** Store identity only, at score activation rather than on saves or playback ticks. */
  function rememberOpened(id: string | null) {
    try {
      if (id) {
        if (browserStorage.getItem(LAST_OPEN_KEY) !== id) browserStorage.setItem(LAST_OPEN_KEY, id);
      } else {
        localStorage.removeItem(LAST_OPEN_KEY);
      }
      setLastOpenedId(id);
    } catch {
      setLastOpenedId(null);
    }
  }

  async function refreshLibrary() {
    try {
      const existing = await listSavedDocuments();
      setSavedDocuments(existing);
      setLibraryError(null);
      return existing;
    } catch (error) {
      setLibraryError({
        text: () =>
          [t('The local library is unavailable.'), error instanceof Error && error.message].filter(Boolean).join(' '),
      });
      return null;
    }
  }

  /** Retry a save, overwriting the server with this tab's snapshot on conflict or when forced. */
  function retrySave(id: string, force = false) {
    const status = libraryStates.current.get(id)?.status;
    // A preview never saves, and an over-limit score cannot save until it shrinks.
    if (status === 'preview' || status === 'too-large') return;
    const isConflict = status === 'conflict';
    const snapshot = librarySnapshots.current.get(id);
    if (isConflict || force) {
      if (snapshot) {
        librarySaver.current?.retry(id, true);
        librarySaver.current?.enqueue(snapshot);
      } else {
        librarySaver.current?.retry(id, true);
      }
    } else {
      if (snapshot) librarySaver.current?.enqueue(snapshot);
      else librarySaver.current?.retry(id);
    }
  }

  /**
   * Look for unsaved changes in this tab's unsaved snapshots, then in
   * the outbox from a previous session. Null means drafts could not be checked;
   * undefined means we checked and found no draft.
   */
  async function findPendingSnapshot(
    id: string,
  ): Promise<{ document: RecentDocument; knownUpdatedAt?: number } | null | undefined> {
    const state = libraryStates.current.get(id)?.status;
    if (state === 'preview') return null;
    const pending =
      state === 'error' || state === 'conflict' || state === 'too-large' ? librarySnapshots.current.get(id) : undefined;
    if (pending) return { document: pending };
    try {
      return (await getOutboxEntry(id)) ?? undefined;
    } catch {
      setDraftStorageError(true);
      return null;
    }
  }

  function markPreview(id: string, xml: string) {
    previewBases.current.set(id, xml);
    const state: LibrarySaveState = { id, status: 'preview' };
    libraryStates.current.set(id, state);
    setSaveStates((previous) => ({ ...previous, [id]: state }));
  }

  return {
    recent,
    recentRef,
    lastOpenedId,
    rememberOpened,
    sessionReady,
    savedDocuments,
    libraryError: libraryError?.text() ?? '',
    draftStorageError,
    saveStates,
    historySuppressed,
    librarySnapshots,
    previewBases,
    libraryStates,
    librarySaver,
    ensureDocuments,
    saveDocument,
    clearHistory,
    refreshLibrary,
    retrySave,
    findPendingSnapshot,
    markPreview,
  };
}

export type DocumentLibrary = ReturnType<typeof useDocumentLibrary>;
