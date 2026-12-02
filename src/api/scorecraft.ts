import { t } from '../i18n/catalogs/app';
import { getLocale } from '../i18n/runtime';

/** Ask the local service for status and error messages in the current UI language. */
export function apiFetch(input: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set('Accept-Language', getLocale());
  return fetch(input, { ...init, headers });
}

export type Health = {
  ok: boolean;
  engine: { available: boolean; name: string; version?: string; detail?: string };
  limits: { maxUploadBytes: number };
};

export type PdfPageRange = { start: number; end: number };

export type ScanResult = {
  id: string;
  status: string;
  message?: string;
  warnings?: string[];
  resultUrl?: string;
  skippedPages?: number[];
};

export type ScanJob = {
  id: string;
  status: 'queued' | 'running' | 'done' | 'error';
  createdAt: number | string;
  originalName?: string;
  message?: string;
  originalUrl?: string;
  resultUrl?: string;
  pageRange?: PdfPageRange;
  pageCount?: number;
};

export type QueuedRecognition = { id: string; reused?: boolean };

export type ScanJobList = { jobs: ScanJob[]; retentionDays: number };

/** Only UUIDs are valid job identifiers. */
export const validJobId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/** Keep the server's explanation, or fall back to the HTTP status. */
export async function responseError(response: Response) {
  try {
    const body = await response.json();
    return typeof body.error === 'string'
      ? body.error
      : typeof body.message === 'string'
        ? body.message
        : t('Request failed (HTTP {status}).', { status: response.status });
  } catch {
    return t('Request failed (HTTP {status}).', { status: response.status });
  }
}

/** Preserve both the HTTP status and the explanation. */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function failed(response: Response) {
  return new ApiError(await responseError(response), response.status);
}

const jobPath = (id: string) => `/api/jobs/${encodeURIComponent(id)}`;

/** A URL suitable for an original page preview in an object or image element. */
export const jobOriginalUrl = (id: string) => `${jobPath(id)}/original`;

/** An incomplete health response means the service is unavailable. */
export async function fetchHealth(): Promise<Health> {
  const res = await apiFetch('/api/health');
  if (!res.ok) throw new Error();
  const data = (await res.json()) as Health;
  if (!data.engine || !data.limits) throw new Error();
  return data;
}

/** Show up to 100 valid jobs. Assume seven days if the service omits retention. */
export async function listScanJobs(): Promise<ScanJobList> {
  const res = await apiFetch('/api/jobs');
  if (!res.ok) throw await failed(res);
  const data = (await res.json()) as ScanJobList;
  if (!Array.isArray(data.jobs)) throw new Error(t('Invalid scan list.'));
  return {
    jobs: data.jobs.filter((job) => typeof job.id === 'string' && validJobId(job.id)).slice(0, 100),
    retentionDays: Number.isFinite(data.retentionDays) ? data.retentionDays : 7,
  };
}

export async function getScanJob(id: string, signal?: AbortSignal): Promise<ScanResult> {
  const response = await apiFetch(jobPath(id), { signal });
  if (!response.ok) throw await failed(response);
  return (await response.json()) as ScanResult;
}

/** Recognition hints are optional when restoring a previous scan. */
export function getScanJobIfAvailable(id: string, signal?: AbortSignal): Promise<ScanResult | null> {
  return apiFetch(jobPath(id), { signal })
    .then((response) => (response.ok ? (response.json() as Promise<ScanResult>) : null))
    .catch(() => null);
}

export async function deleteScanJob(id: string): Promise<void> {
  const res = await apiFetch(jobPath(id), { method: 'DELETE' });
  if (!res.ok) throw await failed(res);
}

export type JobScore = { data: ArrayBuffer; contentType: string };

export async function fetchJobScore(id: string, signal?: AbortSignal): Promise<JobScore> {
  const response = await apiFetch(`${jobPath(id)}/score`, { signal });
  if (!response.ok) throw await failed(response);
  const contentType = response.headers.get('content-type') || '';
  return { data: await response.arrayBuffer(), contentType };
}

export type OriginalProbe = { ok: false } | { ok: true; contentType: string };

/** Check the original's type without downloading its contents. */
export async function probeJobOriginal(id: string, signal?: AbortSignal): Promise<OriginalProbe> {
  const res = await apiFetch(jobOriginalUrl(id), { signal });
  if (!res.ok) return { ok: false };
  const contentType = res.headers.get('content-type') || '';
  await res.body?.cancel();
  return { ok: true, contentType };
}

export async function retryScanJob(id: string, range?: PdfPageRange, signal?: AbortSignal): Promise<ScanResult> {
  const response = await apiFetch(`${jobPath(id)}/retry`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(range ? { pageRange: range } : { skipFirstPage: true }),
    signal,
  });
  if (!response.ok) throw await failed(response);
  return (await response.json()) as ScanResult;
}

export async function submitRecognition(file: File, signal?: AbortSignal): Promise<QueuedRecognition> {
  const body = new FormData();
  body.append('file', file);
  const response = await apiFetch('/api/recognize', { method: 'POST', body, signal });
  if (!response.ok) throw await failed(response);
  return (await response.json()) as QueuedRecognition;
}
