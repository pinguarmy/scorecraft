import { t } from '../i18n/catalogs/app';
import { useCallback, useRef, useState } from 'react';
import { loadDocuments, saveDocuments, upsertDocument } from '../practice/session';
import type { RecentDocument } from '../practice/session';
import {
  createLibrarySaver,
  getOutboxEntry,
  listOutboxEntries,
  listSavedDocuments,
  migrateBrowserDocuments,
} from '../practice/library';
import type { LibrarySaveState, SavedDocumentMetadata } from '../practice/library';
import type { Notice } from './types';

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
  const [sessionReady, setSessionReady] = useState(false);
  const [savedDocuments, setSavedDocuments] = useState<SavedDocumentMetadata[]>([]);
  const [libraryError, setLibraryError] = useState<null | { text: () => string }>(null);
  const [saveStates, setSaveStates] = useState<Record<string, LibrarySaveState>>({});
  const recentRef = useRef<RecentDocument[]>([]);
  const hydrationRef = useRef<Promise<RecentDocument[]> | null>(null);
  // After clearing history, do not repopulate it until the user opens another score.
  const historySuppressed = useRef(false);
  const librarySnapshots = useRef(new Map<string, RecentDocument>());
  const libraryStates = useRef(new Map<string, LibrarySaveState>());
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
        try {
          const outboxEntries = await listOutboxEntries();
          for (const outboxEntry of outboxEntries) {
            librarySnapshots.current.set(outboxEntry.id, outboxEntry.document);
            if (outboxEntry.knownUpdatedAt !== undefined) {
              librarySaver.current?.setKnownVersion(outboxEntry.id, outboxEntry.knownUpdatedAt);
            }
            const state: LibrarySaveState = {
              id: outboxEntry.id,
              status: 'error',
              get error() {
                return t('Your unsaved changes from the last session are still available.');
              },
            };
            libraryStates.current.set(outboxEntry.id, state);
            setSaveStates((previous) => ({ ...previous, [outboxEntry.id]: state }));
          }
          const existing = await listSavedDocuments();
          setSavedDocuments(existing);
          await migrateBrowserDocuments(docs, new Set(existing.map((item) => item.id)));
          if (docs.some((doc) => !existing.some((item) => item.id === doc.id)))
            setSavedDocuments(await listSavedDocuments());
          setLibraryError(null);
        } catch (error) {
          setLibraryError({
            text: () =>
              [
                t('The local library is unavailable. Your browser history is still available.'),
                error instanceof Error && error.message,
              ]
                .filter(Boolean)
                .join(' '),
          });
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
    librarySnapshots.current.set(item.id, item);
    const currentState = libraryStates.current.get(item.id);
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
    persistRecent([]);
    setNotice({
      kind: 'info',
      text: t(
        'Recent history cleared. Your saved scores and archived scans are unchanged. This score will still save to the local library.',
      ),
    });
  }

  async function refreshLibrary() {
    try {
      setSavedDocuments(await listSavedDocuments());
      setLibraryError(null);
    } catch (error) {
      setLibraryError({
        text: () => (error instanceof Error ? error.message : t('The local library is unavailable.')),
      });
    }
  }

  /** Retry a save, overwriting the server with this tab's snapshot on conflict or when forced. */
  function retrySave(id: string, force = false) {
    const isConflict = libraryStates.current.get(id)?.status === 'conflict';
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
   * Look for unsaved changes in this tab's failed or conflicting snapshots, then in
   * the outbox from a previous session. Restore the snapshot and known server version together.
   */
  async function findPendingSnapshot(id: string): Promise<RecentDocument | undefined> {
    const state = libraryStates.current.get(id)?.status;
    let pending = state === 'error' || state === 'conflict' ? librarySnapshots.current.get(id) : undefined;
    if (!pending) {
      const outboxEntry = await getOutboxEntry(id);
      if (outboxEntry) {
        pending = outboxEntry.document;
        librarySnapshots.current.set(id, outboxEntry.document);
        if (outboxEntry.knownUpdatedAt !== undefined) {
          librarySaver.current?.setKnownVersion(id, outboxEntry.knownUpdatedAt);
        }
      }
    }
    return pending;
  }

  return {
    recent,
    recentRef,
    sessionReady,
    savedDocuments,
    libraryError: libraryError?.text() ?? '',
    saveStates,
    historySuppressed,
    librarySnapshots,
    libraryStates,
    librarySaver,
    ensureDocuments,
    saveDocument,
    clearHistory,
    refreshLibrary,
    retrySave,
    findPendingSnapshot,
  };
}

export type DocumentLibrary = ReturnType<typeof useDocumentLibrary>;
