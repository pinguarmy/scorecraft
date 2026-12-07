import { useEffect, useRef } from 'react';
import { t } from '../i18n/catalogs/app';
import { readScore } from '../music';
import { documentId, sanitizeSession } from '../practice/session';
import { saveSavedDocument } from '../practice/library';
import { ApiError, getScanJob, submitRecognition, validJobId } from '../api/scorecraft';
import type { Health, ScanJob } from '../api/scorecraft';
import { QueueFull, importKind, runScanQueue } from './batch-import';
import { isDesktopApp, recognitionUnavailableMessage } from './engine-guidance';
import { scoreBounds } from './score-helpers';
import type { DocumentLibrary } from './useDocumentLibrary';
import type { ScanJobsState } from './useScanJobs';
import type { SetNotice } from './types';

type Options = {
  health: Health | null;
  library: DocumentLibrary;
  scans: ScanJobsState;
  /** True while a score is open; a batch then adds to the library without switching scores. */
  hasScore: () => boolean;
  openSavedDocument: (id: string) => unknown;
  openScan: (job: ScanJob) => unknown;
  setNotice: SetNotice;
};

const MAX_XML_BYTES = 20 * 1024 * 1024;

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (window.clearTimeout(timer), resolve()), { once: true });
  });
}

/**
 * Import several files as separate scores. MusicXML is saved to the library directly. PDFs and
 * images are scanned one after another in the background; each finished scan appears in My scores,
 * and the library stays usable meanwhile. If no score is open, the first imported score opens.
 */
export function useBatchImport({ health, library, scans, hasScore, openSavedDocument, openScan, setNotice }: Options) {
  const controllers = useRef(new Set<AbortController>());
  useEffect(() => {
    const active = controllers.current;
    return () => {
      for (const controller of active) controller.abort();
    };
  }, []);

  async function importFiles(files: readonly File[]) {
    const controller = new AbortController();
    controllers.current.add(controller);
    const { signal } = controller;
    const problems: string[] = [];
    const scoreFiles = files.filter((file) => importKind(file.name) === 'score');
    let scanFiles = files.filter((file) => importKind(file.name) === 'scan');
    for (const file of files.filter((file) => importKind(file.name) === 'unsupported'))
      problems.push(t('{name}: choose a MusicXML, MXL, PDF, PNG or JPEG file.', { name: file.name }));
    if (scanFiles.length && health && !health.engine.available) {
      problems.push(recognitionUnavailableMessage(health, isDesktopApp()));
      scanFiles = [];
    }
    if (health) {
      const limit = health.limits.maxUploadBytes;
      for (const file of scanFiles.filter((item) => item.size > limit)) {
        problems.push(
          t('{name}: larger than the {limit} MB upload limit.', {
            name: file.name,
            limit: Math.round(limit / 1048576),
          }),
        );
      }
      scanFiles = scanFiles.filter((file) => file.size <= limit);
    }
    try {
      let opened = hasScore();
      const savedIds: string[] = [];
      for (const file of scoreFiles) {
        try {
          if (file.size > MAX_XML_BYTES)
            throw new Error(t('MusicXML files must be 20 MB or smaller. Split the score and try again.'));
          const parsed = await readScore(await file.arrayBuffer(), file.name);
          const id = await documentId(parsed.xml);
          await saveSavedDocument(
            {
              id,
              title: parsed.title,
              composer: parsed.composer,
              xml: parsed.xml,
              opened: Date.now(),
              source: file.name,
              session: sanitizeSession(undefined, scoreBounds(parsed)),
            },
            signal,
            true,
          );
          savedIds.push(id);
        } catch (error) {
          if (signal.aborted) return;
          problems.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (savedIds.length) {
        await library.refreshLibrary();
        if (!opened && !hasScore()) {
          opened = true;
          void openSavedDocument(savedIds[0]);
        }
      }
      if (!scanFiles.length) {
        setNotice(summary(savedIds.length, 0, files.length, problems));
        return;
      }
      setNotice({
        kind: 'info',
        text: t('Scanning {count} files one at a time. Each score appears in My scores when it is ready.', {
          count: scanFiles.length,
        }),
      });
      const outcomes = await runScanQueue(scanFiles, {
        signal,
        submit: async (file) => {
          try {
            const queued = await submitRecognition(file, signal);
            if (!validJobId(queued.id)) throw new Error(t('The recognition service did not return a valid job ID.'));
            void scans.refreshScans();
            return queued.id;
          } catch (error) {
            if (error instanceof ApiError && error.status === 429) throw new QueueFull(error.message);
            throw error;
          }
        },
        status: async (id) => {
          const job = await getScanJob(id, signal);
          const status =
            job.status === 'done' || job.status === 'error' || job.status === 'running' ? job.status : 'queued';
          return { status, message: job.message };
        },
        wait: (ms) => sleep(ms, signal),
        onFinished: (outcome) => {
          void scans.refreshScans();
          if (outcome.status === 'done' && outcome.id && !opened && !hasScore()) {
            opened = true;
            void openScan({ id: outcome.id, status: 'done', originalName: outcome.file.name, createdAt: Date.now() });
          }
        },
      });
      if (signal.aborted) return;
      const scanned = outcomes.filter((outcome) => outcome.status === 'done').length;
      const failed = outcomes.filter((outcome) => outcome.status === 'error');
      if (failed.length)
        problems.push(
          t('Could not scan {names}. Failed scans stay in the scan archive under Library settings.', {
            names: failed.map((outcome) => outcome.file.name).join(', '),
          }),
        );
      setNotice(summary(savedIds.length, scanned, files.length, problems));
    } finally {
      controllers.current.delete(controller);
    }
  }

  return { importFiles };
}

function summary(saved: number, scanned: number, total: number, problems: string[]) {
  const imported = saved + scanned;
  const head = t('Imported {count} of {total} files into My scores.', { count: imported, total });
  return { kind: problems.length ? ('error' as const) : ('info' as const), text: [head, ...problems].join(' ') };
}
