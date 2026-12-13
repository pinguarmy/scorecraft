import type { ScanJob } from '../api/scorecraft';
import type { Score } from '../music';

export type RetryablePdf = Pick<ScanJob, 'id' | 'originalName' | 'pageRange' | 'pageCount'>;

/** A message above the score. Error notices are announced with role="alert". */
export type Notice = { kind: 'error' | 'info'; text: string; failedPdf?: RetryablePdf } | null;

/** Original pages come from a local upload or the scan archive. */
export type Original = { url: string; name: string; pdf: boolean; jobId?: string };

/** The active library document, its source, optional scan ID and original opening time. */
export type ActiveDocument = { id: string; source: string; jobId?: string; opened?: number };

export type SetNotice = (notice: Notice) => void;

/** App's activate. Edits pass preserve=true to keep the document and practice session. */
export type Activate = (
  next: Score,
  from: string,
  id: string,
  jobId?: string,
  preserve?: boolean,
  restoredSession?: unknown,
  openedAt?: number,
) => void;
