import { t } from '../i18n/catalogs/app';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { readScore } from '../music';
import type { Score } from '../music';
import { documentId, sanitizeSession } from '../practice/session';
import type { RecentDocument } from '../practice/session';
import { getSavedDocument } from '../practice/library';
import type { RemoteSavedDocument } from '../practice/library';
import {
  fetchJobScore,
  getScanJob,
  getScanJobIfAvailable,
  jobOriginalUrl,
  probeJobOriginal,
  retryScanJob,
  submitRecognition,
  validJobId,
} from '../api/scorecraft';
import type { Health, PdfPageRange, ScanJob, ScanResult } from '../api/scorecraft';
import { scoreBounds } from './score-helpers';
import { isDesktopApp, recognitionErrorMessage, recognitionUnavailableMessage } from './engine-guidance';
import type { DocumentLibrary } from './useDocumentLibrary';
import type { ScanJobsState } from './useScanJobs';
import type { ToolsSection } from './useMobileTools';
import type { ActiveDocument, Original, RetryablePdf, SetNotice } from './types';
import { displaySource, scanDisplayName } from './library-items';

export type ActivateDocument = (
  next: Score,
  from: string,
  id: string,
  jobId?: string,
  preserve?: boolean,
  restoredSession?: unknown,
  openedAt?: number,
) => void;

type Options = {
  /** Starting a new request aborts the previous one. */
  request: RefObject<AbortController | null>;
  /** Ignore stale async results once a newer request has incremented the generation. */
  generation: RefObject<number>;
  activeRef: RefObject<ActiveDocument | null>;
  reviewRef: RefObject<HTMLDetailsElement | null>;
  library: DocumentLibrary;
  scans: ScanJobsState;
  health: Health | null;
  saveCurrent: () => void;
  /** False while the open score holds edits that exist nowhere else (an edited protected preview). */
  canReplaceActive: () => boolean;
  activate: ActivateDocument;
  openTools: (section?: ToolsSection) => void;
  setBusy: (busy: string | (() => string)) => void;
  setNotice: SetNotice;
  setOriginal: Dispatch<SetStateAction<Original | null>>;
  setRecognitionWarnings: (warnings: string[]) => void;
};

/**
 * Open samples, local files, saved scores, browser history and archived scans. MusicXML
 * opens directly; images and PDFs go to local recognition. Failed PDFs can retry without page 1.
 *
 * All paths share the request controller and generation. Check the generation after
 * async work to avoid replacing a score the user opened more recently.
 */
export function useScoreOpening({
  request,
  generation,
  activeRef,
  reviewRef,
  library,
  scans,
  health,
  saveCurrent,
  canReplaceActive,
  activate,
  openTools,
  setBusy,
  setNotice,
  setOriginal,
  setRecognitionWarnings,
}: Options) {
  const { ensureDocuments, librarySaver, librarySnapshots, libraryStates, recentRef, findPendingSnapshot } = library;
  const { refreshScans, deletedJobs, setRetryingJob } = scans;
  const desktop = isDesktopApp();

  /** Abort the previous request and return the controller and token for this one. */
  function beginRequest() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const token = ++generation.current;
    return { controller, token };
  }

  /** Stop waiting in the browser without cancelling jobs already submitted to the server. */
  function cancelWaiting() {
    request.current?.abort();
    generation.current++;
    setBusy('');
    setNotice({
      kind: 'info',
      text: t('The browser stopped waiting. A scan you already submitted may still be running locally.'),
    });
  }

  /** Don't replace the active score if the user changed it while this open was in flight. */
  function openStillCurrent(id: string, token: number) {
    const snapshot = librarySnapshots.current.get(id);
    return () =>
      generation.current === token && (activeRef.current?.id !== id || librarySnapshots.current.get(id) === snapshot);
  }

  /**
   * Checked just before a score replaces the open one, after any slow read or scan. The prompt before
   * navigation cannot see edits made while this open was pending. Leave the open score alone instead;
   * a finished scan stays in the scan archive.
   */
  function keepActiveScore() {
    if (canReplaceActive()) return false;
    setNotice({
      kind: 'info',
      text: t(
        'Left your open score as it is, because it has changes that are not saved. Download a MusicXML backup, then open the score again. A finished scan stays in the scan archive.',
      ),
    });
    return true;
  }

  /**
   * Parse MusicXML, preferring this tab's unsaved edits or the library's corrected version
   * for the same document ID. A failed library read must never overwrite a saved correction.
   */
  async function openXml(
    input: string | ArrayBuffer,
    filename: string,
    from: string,
    { controller, token }: ReturnType<typeof beginRequest>,
    explicitId?: string,
    jobId?: string,
  ) {
    if (generation.current !== token) return;
    await ensureDocuments();
    if (generation.current !== token) return;
    const parsed = await readScore(input, filename);
    const id = await documentId(parsed.xml, explicitId);
    if (generation.current !== token) return;
    let remote: RemoteSavedDocument | null = null;
    saveCurrent();
    const stillCurrent = openStillCurrent(id, token);
    await librarySaver.current?.flush();
    if (!stillCurrent()) return;
    const pending = await findPendingSnapshot(id);
    if (!stillCurrent()) return;
    if (pending === null) {
      throw new Error(
        t(
          'Could not check browser drafts. To protect unsaved changes, open a saved copy from My scores or restore browser storage and reload.',
        ),
      );
    }
    try {
      if (!pending) {
        remote = await getSavedDocument(id, controller.signal);
      }
    } catch (error) {
      if (!stillCurrent()) return;
      // An unread saved correction is not a failed write. Do not activate an
      // older import/cache and then offer to overwrite the unread version.
      throw new Error(
        [
          t(
            'Could not read the local library. Left the score unopened to protect your saved corrections. Check the local service and try again.',
          ),
          error instanceof Error && error.message,
        ]
          .filter(Boolean)
          .join(' '),
        { cause: error },
      );
    }
    if (!stillCurrent()) return;
    const saved = pending?.document ?? remote ?? recentRef.current.find((item) => item.id === id);
    const next = saved && saved.xml !== parsed.xml ? await readScore(saved.xml, 'saved.musicxml') : parsed;
    if (!stillCurrent()) return;
    if (keepActiveScore()) return;
    if (pending?.knownUpdatedAt !== undefined) librarySaver.current?.setKnownVersion(id, pending.knownUpdatedAt);
    if (!pending) libraryStates.current.delete(id);
    if (!pending && remote) {
      librarySaver.current?.setSaved(
        {
          id,
          title: next.title,
          composer: next.composer,
          source: remote.source,
          xml: remote.xml,
          opened: remote.opened,
          session: sanitizeSession(remote.session, scoreBounds(next)),
          ...(remote.jobId ? { jobId: remote.jobId } : {}),
        },
        typeof remote.updatedAt === 'number' ? remote.updatedAt : undefined,
      );
    }
    activate(next, saved?.source || from, id, saved?.jobId || jobId, false, saved?.session, saved?.opened);
    setOriginal(null);
    return true;
  }

  async function loadDemo(repeatStudy = false) {
    const { controller, token } = beginRequest();
    setBusy(() => t('Opening the sample score…'));
    setNotice(null);
    try {
      const filename = repeatStudy ? 'repeat-study.musicxml' : 'first-light.musicxml';
      const res = await fetch(`/samples/${filename}`, { signal: controller.signal });
      if (!res.ok) throw new Error(t('Sample unavailable (HTTP {status}).', { status: res.status }));
      await openXml(await res.text(), filename, repeatStudy ? 'Repeat study sample · CC0' : 'Original sample · CC0', {
        controller,
        token,
      });
    } catch (e) {
      if (!controller.signal.aborted)
        setNotice({ kind: 'error', text: e instanceof Error ? e.message : t('Could not open the sample.') });
    } finally {
      if (generation.current === token) setBusy('');
    }
  }

  /** Poll every 1.2 seconds for up to 10 minutes. Show queued or running progress as we wait. */
  async function waitForJob(
    id: string,
    controller: AbortController,
    token: number,
    onFailed?: () => void,
  ): Promise<ScanResult> {
    const started = Date.now();
    while (!controller.signal.aborted && generation.current === token) {
      if (Date.now() - started > 10 * 60 * 1000)
        throw new Error(t('The browser stopped waiting after 10 minutes. Check the local recognition service.'));
      const job = await getScanJob(id, controller.signal);
      if (job.status === 'error') {
        onFailed?.();
        throw new Error(job.message || t('Audiveris could not read this score. Try a clear scan of a flat page.'));
      }
      if (job.status === 'done') return job;
      setBusy(() =>
        job.status === 'queued'
          ? t('Scan queued. Waiting for Audiveris…')
          : job.message
            ? t('Audiveris is reading the score: {message}', { message: job.message })
            : t('Audiveris is reading the score. Complex pages can take a few minutes…'),
      );
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          controller.signal.removeEventListener('abort', abort);
          resolve();
        }, 1200);
        const abort = () => {
          window.clearTimeout(timer);
          reject(new DOMException('Aborted', 'AbortError'));
        };
        controller.signal.addEventListener('abort', abort, { once: true });
      });
    }
    throw new DOMException('Aborted', 'AbortError');
  }

  async function loadRecognizedJob(
    id: string,
    job: ScanResult,
    name: string,
    controller: AbortController,
    token: number,
  ) {
    const { data, contentType } = await fetchJobScore(id, controller.signal);
    const filename =
      /mxl/i.test(contentType) || /\.mxl(?:$|\?)/i.test(job.resultUrl || '') ? 'recognized.mxl' : 'recognized.musicxml';
    return openXml(data, filename, `Local scan · ${name}`, { controller, token }, `job:${id}`, id);
  }

  /** Show the original and open the review panel once the scan is ready. */
  function showRecognitionResult(original: Original, warnings: string[] | undefined, text: string) {
    setOriginal(original);
    if (reviewRef.current) reviewRef.current.open = true;
    openTools('review');
    setRecognitionWarnings(warnings ?? []);
    setNotice({ kind: 'info', text });
  }

  async function importFile(file: File) {
    const { controller, token } = beginRequest();
    setNotice(null);
    setBusy(() => t('Reading {name}…', { name: file.name }));
    let failedPdf: RetryablePdf | undefined;
    try {
      if (/\.(musicxml|xml|mxl)$/i.test(file.name)) {
        if (file.size > 20 * 1024 * 1024)
          throw new Error(t('MusicXML files must be 20 MB or smaller. Split the score and try again.'));
        await openXml(await file.arrayBuffer(), file.name, file.name, { controller, token });
        return;
      }
      if (!/\.(pdf|png|jpe?g)$/i.test(file.name)) throw new Error(t('Choose a MusicXML, MXL, PDF, PNG or JPEG file.'));
      if (health && file.size > health.limits.maxUploadBytes) {
        throw new Error(
          t('The file exceeds the service’s {limit} MB upload limit.', {
            limit: Math.round(health.limits.maxUploadBytes / 1024 / 1024),
          }),
        );
      }
      if (health && !health.engine.available) {
        throw new Error(recognitionUnavailableMessage(health, desktop));
      }
      setBusy(() => t('Sending the file to Audiveris on this device…'));
      const queued = await submitRecognition(file, controller.signal);
      if (!queued.id || !validJobId(queued.id))
        throw new Error(t('The recognition service did not return a valid job ID.'));
      if (queued.reused) setBusy(() => t('Found a matching scan. Restoring the results…'));
      const job = await waitForJob(queued.id, controller, token, () => {
        if (/\.pdf$/i.test(file.name)) failedPdf = { id: queued.id, originalName: file.name };
      });
      const opened = await loadRecognizedJob(queued.id, job, file.name, controller, token);
      void refreshScans();
      if (opened && generation.current === token) {
        showRecognitionResult(
          { url: URL.createObjectURL(file), name: file.name, pdf: /\.pdf$/i.test(file.name), jobId: queued.id },
          job.warnings,
          t('Scan results are ready. In the review panel, compare pitches, rhythms and voices with the original.'),
        );
      }
    } catch (e) {
      if (!controller.signal.aborted && generation.current === token) {
        const message = e instanceof Error ? e.message : t('Could not import the file. Try again.');
        if (failedPdf) void refreshScans();
        setNotice({ kind: 'error', text: recognitionErrorMessage(message, desktop), failedPdf });
      }
    } finally {
      if (generation.current === token) setBusy('');
    }
  }

  /** Retry a failed PDF, keeping both the complete original and the failed scan. */
  async function retryPdf(job: RetryablePdf, range?: PdfPageRange) {
    if (!validJobId(job.id) || deletedJobs.current.has(job.id) || !/\.pdf$/i.test(job.originalName || '')) return;
    const { controller, token } = beginRequest();
    setRetryingJob(job.id);
    setBusy(() =>
      t(range ? 'Scanning the selected PDF pages…' : 'Scanning from page 2. The original PDF is unchanged…'),
    );
    setNotice(
      range
        ? null
        : {
            kind: 'info',
            text: t(
              'Starting a new scan without the cover page. The original PDF and failed scan are kept. The remaining pages may still fail to scan.',
            ),
          },
    );
    let failedPdf = range ? { ...job, pageRange: range } : job;
    try {
      const queued = await retryScanJob(job.id, range, controller.signal);
      if (!validJobId(queued.id)) throw new Error(t('The retry did not return a valid job ID.'));
      void refreshScans();
      const completed = await waitForJob(queued.id, controller, token, () => {
        failedPdf = { ...failedPdf, id: queued.id };
      });
      const opened = await loadRecognizedJob(
        queued.id,
        completed,
        range ? job.originalName || 'Scanned PDF' : `${job.originalName || 'Scanned PDF'} · Page 1 skipped`,
        controller,
        token,
      );
      if (opened && generation.current === token) {
        showRecognitionResult(
          {
            url: jobOriginalUrl(queued.id),
            get name() {
              return job.originalName || t('Original PDF');
            },
            pdf: true,
            jobId: queued.id,
          },
          completed.warnings,
          range
            ? t('Loaded the selected PDF pages. The full PDF is available for comparison.')
            : t('Loaded the scan from page 2 onward. The full PDF is available in the review panel.'),
        );
      }
    } catch (e) {
      if (!controller.signal.aborted && generation.current === token) {
        setNotice({
          kind: 'error',
          text: t(
            range ? 'Could not scan the selected PDF pages: {message}' : 'Could not retry without the cover: {message}',
            {
              message: recognitionErrorMessage(e instanceof Error ? e.message : String(e), desktop),
            },
          ),
          failedPdf,
        });
      }
    } finally {
      if (generation.current === token) setBusy('');
      setRetryingJob(null);
      void refreshScans();
    }
  }

  /** Prefer unsaved edits in this tab or its outbox over a saved library entry. */
  async function openSavedDocument(id: string) {
    const { controller, token } = beginRequest();
    saveCurrent();
    const stillCurrent = openStillCurrent(id, token);
    setBusy(() => t('Opening the saved score…'));
    setNotice(null);
    try {
      await ensureDocuments();
      if (!stillCurrent()) return;
      await librarySaver.current?.flush();
      if (!stillCurrent()) return;
      const pending = await findPendingSnapshot(id);
      if (!stillCurrent()) return;
      let saved: RecentDocument | RemoteSavedDocument;
      if (pending) {
        saved = pending.document;
      } else {
        const remote = await getSavedDocument(id, controller.signal);
        if (!stillCurrent()) return;
        if (!remote) throw new Error(t('This score is no longer in the local library.'));
        saved = remote;
      }
      const parsed = await readScore(saved.xml, 'saved.musicxml');
      if (!stillCurrent()) return;
      if (keepActiveScore()) return;
      if (pending?.knownUpdatedAt !== undefined) librarySaver.current?.setKnownVersion(id, pending.knownUpdatedAt);
      if (pending === null) {
        library.markPreview(id, parsed.xml);
      } else if (!pending) {
        libraryStates.current.delete(id);
        librarySaver.current?.setSaved(
          {
            id,
            title: parsed.title,
            composer: parsed.composer,
            source: saved.source,
            xml: saved.xml,
            opened: saved.opened,
            session: sanitizeSession(saved.session, scoreBounds(parsed)),
            ...(saved.jobId ? { jobId: saved.jobId } : {}),
          },
          typeof (saved as RemoteSavedDocument).updatedAt === 'number'
            ? (saved as RemoteSavedDocument).updatedAt
            : undefined,
        );
      }
      activate(parsed, saved.source, saved.id, saved.jobId, false, saved.session, saved.opened);
      setOriginal(null);
      if (saved.jobId)
        await restoreOriginal(saved.jobId, () => displaySource(saved.source, saved.jobId), token, controller.signal);
      return generation.current === token;
    } catch (error) {
      if (stillCurrent()) {
        setNotice({
          kind: 'error',
          text: error instanceof Error ? error.message : t('Could not open the saved score.'),
        });
      }
    } finally {
      if (generation.current === token) setBusy('');
    }
  }

  /** Restore a score from browser history. */
  async function openRecent(item: RecentDocument) {
    const { controller, token } = beginRequest();
    setNotice(null);
    setBusy(() => t('Restoring the local score…'));
    try {
      const opened = await openXml(
        item.xml,
        'recent.musicxml',
        item.source,
        { controller, token },
        item.id,
        item.jobId,
      );
      if (opened && item.jobId)
        await restoreOriginal(item.jobId, () => displaySource(item.source, item.jobId), token, controller.signal);
      return opened && generation.current === token;
    } catch (e) {
      if (!controller.signal.aborted && generation.current === token) {
        setNotice({
          kind: 'error',
          text: t('Could not restore the score: {message}', { message: e instanceof Error ? e.message : String(e) }),
        });
      }
    } finally {
      if (generation.current === token) setBusy('');
    }
  }

  /**
   * Restore the archived original and its recognition warnings after opening the score.
   * A missing, expired or unsupported original must not prevent practice.
   */
  async function restoreOriginal(jobId: string, originalName: () => string, token: number, signal: AbortSignal) {
    if (!validJobId(jobId) || deletedJobs.current.has(jobId)) return;
    const url = jobOriginalUrl(jobId);
    try {
      const probe = await probeJobOriginal(jobId, signal);
      if (!probe.ok) {
        if (generation.current === token) {
          setNotice({
            kind: 'info',
            text: t(
              'The score is open, but the original is missing, expired or unreadable. You can still practice and export your saved corrections.',
            ),
          });
        }
        return;
      }
      const mime = probe.contentType;
      const metadata = await getScanJobIfAvailable(jobId, signal);
      if (generation.current === token && metadata?.warnings) setRecognitionWarnings(metadata.warnings);
      if (!/^image\/(png|jpeg)/i.test(mime) && !/^application\/pdf/i.test(mime)) return;
      if (generation.current === token && !deletedJobs.current.has(jobId)) {
        setOriginal({
          url,
          get name() {
            return originalName();
          },
          pdf: /^application\/pdf/i.test(mime),
          jobId,
        });
      }
    } catch (e) {
      if (!signal.aborted && generation.current === token) {
        setNotice({
          kind: 'info',
          text: t('The score is open, but the original could not be read: {message}', {
            message: e instanceof Error ? e.message : String(e),
          }),
        });
      }
    }
  }

  /**
   * Open the library correction first, then a correction from browser history, and only
   * then the original scan result from the server. Open the review panel when ready.
   */
  async function openScan(job: ScanJob) {
    if (!validJobId(job.id) || job.status !== 'done') return;
    await ensureDocuments();
    if (library.savedDocuments.some((item) => item.id === `job:${job.id}`)) {
      if (await openSavedDocument(`job:${job.id}`)) openTools('review');
      return;
    }
    const corrected = recentRef.current.find((item) => item.jobId === job.id);
    if (corrected) {
      if (await openRecent(corrected)) openTools('review');
      return;
    }
    const { controller, token } = beginRequest();
    setBusy(() => t('Opening the archived scan…'));
    setNotice(null);
    try {
      const { data } = await fetchJobScore(job.id, controller.signal);
      const opened = await openXml(
        data,
        'scan.musicxml',
        `Local scan · ${job.originalName || 'Archived scan'}`,
        { controller, token },
        `job:${job.id}`,
        job.id,
      );
      if (!opened) return;
      await restoreOriginal(job.id, () => scanDisplayName(job.originalName), token, controller.signal);
      if (generation.current === token) openTools('review');
    } catch (e) {
      if (!controller.signal.aborted && generation.current === token) {
        setNotice({
          kind: 'error',
          text: t('Could not open the archived scan: {message}', {
            message: e instanceof Error ? e.message : String(e),
          }),
        });
      }
    } finally {
      if (generation.current === token) setBusy('');
    }
  }

  return { loadDemo, importFile, retryPdf, openSavedDocument, openRecent, openScan, cancelWaiting };
}

export type ScoreOpening = ReturnType<typeof useScoreOpening>;
