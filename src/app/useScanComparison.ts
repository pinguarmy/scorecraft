import { useEffect, useMemo, useState } from 'react';
import { ApiError, fetchJobScore, validJobId } from '../api/scorecraft';
import { readScore } from '../music';
import type { Score } from '../music';
import { compareWithScan } from './scan-diff';
import type { ScanComparison } from './scan-diff';

type Loaded = { jobId: string; scan: Score } | { jobId: string; failure: 'unavailable' | 'failed' };

export type ScanComparisonState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'failed'; retry: () => void }
  | ({ status: 'ready' } & ScanComparison);

/**
 * Compare the open score with the unedited recognition result the local server keeps for a scan.
 *
 * The result is fetched once per scan and only after the review panel is opened. A missing or
 * expired result leaves the state at "unavailable"; it never blocks practice or export.
 */
export function useScanComparison(jobId: string | undefined, reviewing: boolean, score: Score | null) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const usable = !!jobId && validJobId(jobId);
  const needsFetch = usable && reviewing && loaded?.jobId !== jobId;

  useEffect(() => {
    if (!needsFetch || !jobId) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const { data } = await fetchJobScore(jobId, controller.signal);
        const scan = await readScore(data, 'scan-result.musicxml');
        if (!controller.signal.aborted) setLoaded({ jobId, scan });
      } catch (error) {
        if (!controller.signal.aborted)
          setLoaded({
            jobId,
            failure: error instanceof ApiError && [404, 410].includes(error.status) ? 'unavailable' : 'failed',
          });
      }
    })();
    return () => controller.abort();
  }, [needsFetch, jobId]);

  return useMemo<ScanComparisonState>(() => {
    if (!usable || !score) return { status: 'none' };
    if (loaded?.jobId !== jobId) return { status: reviewing ? 'loading' : 'none' };
    if ('failure' in loaded)
      return loaded.failure === 'failed'
        ? { status: 'failed', retry: () => setLoaded(null) }
        : { status: 'unavailable' };
    return { status: 'ready', ...compareWithScan(loaded.scan, score) };
  }, [usable, score, loaded, jobId, reviewing]);
}
