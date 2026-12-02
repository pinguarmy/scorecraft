import { t } from '../i18n/catalogs/library-ui';
import { getLocale } from '../i18n/runtime';
import { useState } from 'react';
import type { PdfPageRange, ScanJob } from '../api/scorecraft';
import type { RetryablePdf } from '../app/types';
import type { ScanJobsState } from '../app/useScanJobs';
import { PdfRangeRetry } from './PdfRangeRetry';

const statusLabels: Record<ScanJob['status'], string> = {
  queued: 'Queued',
  running: 'Recognizing…',
  done: 'Complete',
  error: 'Failed',
};

/** Offer to skip a PDF cover if recognition could not find a staff. */
const canRetryWithoutCover = (job: ScanJob) =>
  job.status === 'error' &&
  !job.pageRange &&
  /\.pdf$/i.test(job.originalName || '') &&
  /(?:五线谱|staff|staves|regular\s*staff)/i.test(job.message || '');

type Props = {
  scans: ScanJobsState;
  onOpenScan: (job: ScanJob) => void;
  onRetryWithoutCover: (job: ScanJob) => void;
  onRetryPages: (job: RetryablePdf, range: PdfPageRange) => void;
  onDeleteScan: (job: ScanJob) => void;
};

/** Recognition jobs whose originals are still available from the local server. */
export function ScanArchive({ scans, onOpenScan, onRetryWithoutCover, onRetryPages, onDeleteScan }: Props) {
  const { scanJobs, scanBusy, scanError, scanRetention, deleteJobId, setDeleteJobId, deletingJob, retryingJob } = scans;
  const [scanOpen, setScanOpen] = useState(false);

  return (
    <section className="scan-library" aria-label={t('Local scan archive')}>
      <div className="section-heading">
        <button
          className="scan-heading"
          aria-label={t('Scan archive')}
          aria-expanded={scanOpen}
          onClick={() => {
            setScanOpen((v) => !v);
            if (!scanOpen) void scans.refreshScans();
          }}
        >
          {t('Scan archive')} <span>{scanOpen ? '−' : '＋'}</span>
        </button>
        <button
          className="text-button"
          onClick={() => void scans.refreshScans()}
          disabled={scanBusy}
          aria-label={t('Refresh scan archive')}
        >
          ↻
        </button>
      </div>
      {scanOpen && (
        <div className="scan-library-body">
          <p className="micro-copy">
            {t(
              'The local server keeps scans for {days} days. Deleting a scan leaves your corrected copy in the browser.',
              { days: scanRetention },
            )}
          </p>
          {scanBusy && (
            <p role="status" className="micro-copy">
              {t('Loading scan archive…')}
            </p>
          )}
          {scanError && (
            <p className="scan-error" role="alert">
              {scanError}
            </p>
          )}
          {!scanBusy && !scanJobs.length && !scanError && <p className="micro-copy">{t('No archived scans yet.')}</p>}
          <ul className="scan-list">
            {scanJobs.map((job) => (
              <li key={job.id} data-job-id={job.id}>
                <div className="scan-item-heading">
                  <strong title={job.originalName || t('Archived scan')}>
                    {job.originalName || t('Archived scan')}
                  </strong>
                  <span className={`scan-status ${job.status}`}>{t(statusLabels[job.status])}</span>
                </div>
                <small>
                  {new Date(job.createdAt).toLocaleDateString(getLocale(), { month: 'long', day: 'numeric' })}
                </small>
                {job.pageRange && (
                  <small>
                    {job.pageRange.start === job.pageRange.end
                      ? t('Original PDF page {page}', { page: job.pageRange.start })
                      : t('Original PDF pages {start}–{end}', job.pageRange)}
                  </small>
                )}
                {job.message && <p className="scan-message">{job.message}</p>}
                {canRetryWithoutCover(job) && (
                  <button
                    className="text-button retry-cover-button"
                    disabled={!!retryingJob}
                    onClick={() => onRetryWithoutCover(job)}
                  >
                    {retryingJob === job.id ? t('Retrying without the cover…') : t('Skip page 1 and retry')}
                  </button>
                )}
                {job.status === 'error' && !!job.originalUrl && /\.pdf$/i.test(job.originalName || '') && (
                  <PdfRangeRetry job={job} onRetry={onRetryPages} disabled={!!retryingJob} />
                )}
                <div className="scan-actions">
                  <button
                    className="text-button"
                    disabled={job.status !== 'done'}
                    aria-label={t('Open scan: {name}', { name: job.originalName || t('Archived scan') })}
                    onClick={() => onOpenScan(job)}
                  >
                    {t('Open score and original ↗')}
                  </button>
                  {(job.status === 'done' || job.status === 'error') && (
                    <button
                      className="text-button delete-scan"
                      aria-label={t('Delete scan: {name}', { name: job.originalName || t('Archived scan') })}
                      onClick={() => setDeleteJobId(job.id)}
                    >
                      {t('Delete')}
                    </button>
                  )}
                </div>
                {deleteJobId === job.id && (
                  <div className="scan-delete-confirm">
                    <p>
                      {t('Delete the original and result for this scan? Your corrected copy in the browser will stay.')}
                    </p>
                    <button
                      className="text-button delete-scan"
                      disabled={!!deletingJob}
                      onClick={() => onDeleteScan(job)}
                    >
                      {deletingJob === job.id ? t('Deleting…') : t('Confirm scan deletion')}
                    </button>
                    <button className="text-button" disabled={!!deletingJob} onClick={() => setDeleteJobId(null)}>
                      {t('Cancel')}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
