import { useCallback, useRef, useState } from 'react';
import { ApiError, deleteScanJob, listScanJobs, validJobId } from '../api/scorecraft';
import type { ScanJob } from '../api/scorecraft';
import { t } from '../i18n/catalogs/app';
import { getLocale } from '../i18n/runtime';

/**
 * Track archived scans and their delete/retry actions. App requests the list when it
 * restores the library and again when the user changes the display language.
 */
export function useScanJobs() {
  const [scanJobs, setScanJobs] = useState<ScanJob[]>([]);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanRetention, setScanRetention] = useState(7);
  const [deleteJobId, setDeleteJobId] = useState<string | null>(null);
  const [deletingJob, setDeletingJob] = useState<string | null>(null);
  const [retryingJob, setRetryingJob] = useState<string | null>(null);
  const latestRefresh = useRef(0);
  // Ignore late list and original-page responses for scans deleted during this session.
  const deletedJobs = useRef(new Set<string>());

  const refreshScans = useCallback(async () => {
    const requestId = ++latestRefresh.current;
    const requestedLocale = getLocale();
    const isCurrent = () => requestId === latestRefresh.current && requestedLocale === getLocale();
    setScanBusy(true);
    setScanError('');
    try {
      const data = await listScanJobs();
      if (!isCurrent()) return;
      setScanJobs(data.jobs.filter((job) => !deletedJobs.current.has(job.id)));
      setScanRetention(data.retentionDays);
    } catch (e) {
      if (isCurrent()) setScanError(e instanceof Error ? e.message : t('Could not load archived scans.'));
    } finally {
      if (isCurrent()) setScanBusy(false);
    }
  }, []);

  /** Delete the result and original before asking App to clear its preview. */
  async function deleteScan(job: ScanJob, onDeleted: (jobId: string) => void) {
    if (!validJobId(job.id)) return;
    setDeletingJob(job.id);
    setScanError('');
    try {
      await deleteScanJob(job.id);
      deletedJobs.current.add(job.id);
      setScanJobs((jobs) => jobs.filter((item) => item.id !== job.id));
      setDeleteJobId(null);
      onDeleted(job.id);
    } catch (e) {
      const message =
        e instanceof ApiError && e.status === 409
          ? t('{message} Refresh and try again later.', { message: e.message })
          : e instanceof Error
            ? e.message
            : String(e);
      setScanError(t('Could not delete the scan: {message}', { message }));
    } finally {
      setDeletingJob(null);
    }
  }

  return {
    scanJobs,
    scanBusy,
    scanError,
    scanRetention,
    deleteJobId,
    setDeleteJobId,
    deletingJob,
    retryingJob,
    setRetryingJob,
    deletedJobs,
    refreshScans,
    deleteScan,
  };
}

export type ScanJobsState = ReturnType<typeof useScanJobs>;
