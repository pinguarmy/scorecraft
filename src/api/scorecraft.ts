import { t } from '../i18n/messages';
import { getLocale } from '../i18n/runtime';

/** Ask the local service for status and error messages in the current UI language. */
export function apiFetch(input: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set('Accept-Language', getLocale());
  return fetch(input, { ...init, headers });
}

export type Health = {
  engine: { available: boolean; name: string; version?: string; detail?: string };
  limits: { maxUploadBytes: number };
};

export type PdfPageRange = { start: number; end: number };

export type ScanResult = {
  id: string;
  status: string;
  message?: string;
  warnings?: string[];
};

export type ScanJob = {
  id: string;
  status: 'queued' | 'running' | 'done' | 'error';
  createdAt: number | string;
  originalName?: string;
  message?: string;
  originalUrl?: string;
  pageRange?: PdfPageRange;
  pageCount?: number;
};

export type QueuedRecognition = { id: string; reused?: boolean };

export type ScanJobList = { jobs: ScanJob[]; retentionDays: number };

/** Only UUIDs are valid job identifiers. */
export const validJobId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/** Preserve both the HTTP status and the explanation. */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** Keep the server's explanation, or fall back to the HTTP status. */
async function failed(response: Response) {
  const body = await response.json().catch(() => null);
  const message =
    typeof body?.message === 'string'
      ? body.message
      : t('Request failed (HTTP {status}).', { status: response.status });
  return new ApiError(message, response.status);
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

export async function listScanJobs(): Promise<ScanJobList> {
  const res = await apiFetch('/api/jobs');
  if (!res.ok) throw await failed(res);
  return (await res.json()) as ScanJobList;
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

export async function fetchJobScore(id: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await apiFetch(`${jobPath(id)}/score`, { signal });
  if (!response.ok) throw await failed(response);
  return response.arrayBuffer();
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
