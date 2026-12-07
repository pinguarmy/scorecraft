// My scores combines browser history, the local library, pending saves and completed scans.
import { t } from '../i18n/catalogs/app';
import type { ScanJob } from '../api/scorecraft';
import type { LibrarySaveState, SavedDocumentMetadata } from '../practice/library';
import type { PracticePreview, PracticeSession, RecentDocument } from '../practice/session';

export type LibraryItemState = 'saved' | 'saving' | 'unsaved' | 'cached' | 'scan' | 'scanning';

export type LibraryItem = {
  id: string;
  title: string;
  opened: number;
  composer?: string;
  source?: string;
  jobId?: string;
  state: LibraryItemState;
  recent?: RecentDocument;
  scan?: ScanJob;
};

export type ResumeTarget = { item: LibraryItem; practice?: PracticePreview };

/** A pending snapshot may be a no-op from closing a tab. Label only settings the server confirms. */
export function savedPracticePreview(saved?: PracticePreview, draft?: PracticeSession): PracticePreview | undefined {
  if (!saved || !draft) return saved;
  if (draft.tempo !== saved.tempo || draft.loop !== !!saved.loop) return undefined;
  if (saved.loop && (draft.loopStart !== saved.loop.start || draft.loopEnd !== saved.loop.end)) return undefined;
  return saved;
}

export const libraryItemStateLabels: Record<LibraryItemState, string> = {
  get saved() {
    return t('Saved');
  },
  get saving() {
    return t('Saving');
  },
  get unsaved() {
    return t('Not saved');
  },
  get cached() {
    return t('Recently cached');
  },
  get scan() {
    return t('Scan complete');
  },
  get scanning() {
    return t('Scanning…');
  },
};

/** The fallback is also the accessible name for the open button. */
export const libraryItemTitle = (title: string | undefined) => title?.trim() || t('Untitled score');

const samples = ['Original sample · CC0', 'Repeat study sample · CC0'] as const;
const scanLabel = 'Local scan · {name}';
const skipLabel = '{name} · Page 1 skipped';
const storedAs = (value: string, key: string) => value === key || value === t(key, undefined, 'zh-CN');

export function scanDisplayName(name?: string): string {
  return !name || storedAs(name, 'Archived scan') ? t('Archived scan') : name;
}

/** New sources use English in storage. Read both editions without rewriting saved scores or filenames. */
export function displaySource(source: string, jobId?: string): string {
  for (const sample of samples) if (storedAs(source, sample)) return t(sample);
  if (!jobId) return source;
  for (const language of ['en', 'zh-CN'] as const) {
    const prefix = t(scanLabel, { name: '' }, language);
    if (!source.startsWith(prefix)) continue;
    const rawName = source.slice(prefix.length);
    const suffix = t(skipLabel, { name: '' }, language);
    const skipped = rawName.endsWith(suffix);
    const filename = skipped ? rawName.slice(0, -suffix.length) : rawName;
    const name = storedAs(filename, 'Scanned PDF') ? t('Scanned PDF') : scanDisplayName(filename);
    return t(scanLabel, { name: skipped ? t(skipLabel, { name }) : name });
  }
  return source;
}

/** Composer and source name tell same-title scores apart. */
export function libraryItemDetail(item: LibraryItem) {
  const source = item.source ? displaySource(item.source, item.jobId) : '';
  return [item.composer?.trim(), source !== item.title ? source : ''].filter(Boolean).join(' · ');
}

/**
 * For the same ID, a library entry takes precedence over browser history, and a live
 * snapshot over both. List completed scans only if no document represents them, and
 * scans still in progress as items that cannot be opened yet.
 * Sort by most recently opened. Resolve fallback titles when read, even on memoized items.
 */
export function buildLibraryItems(
  recent: readonly RecentDocument[],
  savedDocuments: readonly SavedDocumentMetadata[],
  saveStates: Readonly<Record<string, LibrarySaveState>>,
  snapshots: ReadonlyMap<string, RecentDocument>,
  scanJobs: readonly ScanJob[],
): LibraryItem[] {
  const items = new Map<string, LibraryItem>();
  for (const doc of recent) {
    items.set(doc.id, {
      id: doc.id,
      get title() {
        return libraryItemTitle(doc.title);
      },
      opened: doc.opened,
      composer: doc.composer,
      source: doc.source,
      jobId: doc.jobId,
      state: 'cached',
      recent: doc,
    });
  }
  for (const doc of savedDocuments) {
    items.set(doc.id, {
      ...items.get(doc.id),
      id: doc.id,
      get title() {
        return libraryItemTitle(doc.title);
      },
      opened: doc.opened,
      composer: doc.composer,
      source: doc.source,
      jobId: doc.jobId,
      state: 'saved',
    });
  }
  for (const [id, state] of Object.entries(saveStates)) {
    if (state.status === 'preview') continue;
    const doc = snapshots.get(id);
    if (!doc) continue;
    items.set(id, {
      ...items.get(id),
      id,
      get title() {
        return libraryItemTitle(doc.title);
      },
      opened: doc.opened,
      composer: doc.composer,
      source: doc.source,
      jobId: doc.jobId,
      state: state.status === 'saved' ? 'saved' : state.status === 'saving' ? 'saving' : 'unsaved',
    });
  }
  for (const job of scanJobs) {
    // A scan still waiting or running is listed so a batch of dropped files shows up at once.
    if (job.status === 'queued' || job.status === 'running') {
      const id = 'job:' + job.id;
      if (!items.has(id))
        items.set(id, {
          id,
          get title() {
            return scanDisplayName(job.originalName);
          },
          opened: new Date(job.createdAt).getTime(),
          jobId: job.id,
          state: 'scanning',
          scan: job,
        });
      continue;
    }
    if (
      job.status !== 'done' ||
      [...items.values()].some((item) => item.jobId === job.id || item.id === 'job:' + job.id)
    ) {
      continue;
    }
    const id = 'job:' + job.id;
    items.set(id, {
      id,
      get title() {
        return scanDisplayName(job.originalName);
      },
      opened: new Date(job.createdAt).getTime(),
      jobId: job.id,
      state: 'scan',
      scan: job,
    });
  }
  return [...items.values()].sort((a, b) => b.opened - a.opened);
}
