/**
 * Several files dropped or chosen at once: each becomes its own score. MusicXML goes straight into
 * the library; PDFs and images each get their own scan. The local service runs one scan at a time
 * and accepts only a few waiting scans, so this queue submits the next file when there is room
 * instead of failing the rest of the batch.
 */
export type ImportKind = 'score' | 'scan' | 'unsupported';

export function importKind(name: string): ImportKind {
  if (/\.(musicxml|xml|mxl)$/i.test(name)) return 'score';
  if (/\.(pdf|png|jpe?g)$/i.test(name)) return 'scan';
  return 'unsupported';
}

export type ScanStatus = 'queued' | 'running' | 'done' | 'error';

export type ScanOutcome<F> = { file: F; id?: string; status: 'done' | 'error'; message?: string };

export type ScanQueueProgress = { total: number; finished: number; failed: number };

export type ScanQueueDeps<F> = {
  /** Submit one file and return its job ID. Throw `QueueFull` when the service has no room. */
  submit: (file: F) => Promise<string>;
  status: (id: string) => Promise<{ status: ScanStatus; message?: string }>;
  wait: (ms: number) => Promise<void>;
  signal?: AbortSignal;
  onProgress?: (progress: ScanQueueProgress) => void;
  /** Called once per finished scan, in the order they finish. */
  onFinished?: (outcome: ScanOutcome<F>) => void;
  pollMs?: number;
};

/** The service refused a new scan because its queue is full; retry after a waiting scan finishes. */
export class QueueFull extends Error {
  constructor(message = 'The scan queue is full.') {
    super(message);
    this.name = 'QueueFull';
  }
}

export async function runScanQueue<F>(files: readonly F[], deps: ScanQueueDeps<F>): Promise<ScanOutcome<F>[]> {
  const outcomes: Array<ScanOutcome<F> | undefined> = new Array(files.length);
  const active = new Map<string, number>();
  const pollMs = deps.pollMs ?? 1500;
  let next = 0;
  let failed = 0;
  let finished = 0;
  const report = () => deps.onProgress?.({ total: files.length, finished, failed });
  const finish = (index: number, outcome: ScanOutcome<F>) => {
    outcomes[index] = outcome;
    finished++;
    if (outcome.status === 'error') failed++;
    deps.onFinished?.(outcome);
    report();
  };
  const aborted = () => deps.signal?.aborted === true;

  report();
  while (!aborted() && (next < files.length || active.size)) {
    // Submit as many files as the service accepts.
    while (next < files.length && !aborted()) {
      const index = next;
      try {
        const id = await deps.submit(files[index]);
        active.set(id, index);
        next++;
      } catch (error) {
        if (error instanceof QueueFull && active.size) break;
        next++;
        finish(index, { file: files[index], status: 'error', message: errorMessage(error) });
      }
    }
    if (!active.size) continue;
    await deps.wait(pollMs);
    if (aborted()) break;
    for (const [id, index] of [...active]) {
      let state: { status: ScanStatus; message?: string };
      try {
        state = await deps.status(id);
      } catch (error) {
        active.delete(id);
        finish(index, { file: files[index], id, status: 'error', message: errorMessage(error) });
        continue;
      }
      if (state.status === 'done' || state.status === 'error') {
        active.delete(id);
        finish(index, { file: files[index], id, status: state.status, message: state.message });
      }
    }
  }
  return outcomes.filter((item): item is ScanOutcome<F> => !!item);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
