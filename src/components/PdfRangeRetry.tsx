import { useId, useState } from 'react';
import { jobOriginalUrl, type PdfPageRange } from '../api/scorecraft';
import type { RetryablePdf } from '../app/types';
import { t } from '../i18n/catalogs/library-ui';

/** Use the PDF viewer's physical page numbers, not the publication's printed numbering. */
export function PdfRangeRetry({
  job,
  disabled,
  initiallyOpen = false,
  onRetry,
}: {
  job: RetryablePdf;
  disabled: boolean;
  initiallyOpen?: boolean;
  onRetry: (job: RetryablePdf, range: PdfPageRange) => void;
}) {
  const hintId = useId();
  const [first, setFirst] = useState(job.pageRange?.start.toString() ?? '');
  return (
    <details className="pdf-range-retry" open={initiallyOpen}>
      <summary>{t('Choose PDF pages and retry')}</summary>
      <form
        aria-describedby={hintId}
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const start = Number(data.get('start'));
          const end = Number(data.get('end'));
          if (!disabled && Number.isSafeInteger(start) && Number.isSafeInteger(end) && start > 0 && end >= start)
            onRetry(job, { start, end });
        }}
      >
        <p id={hintId}>
          {t(
            'Count from the very first PDF page, including any cover. Use that count, not the numbers printed on the score.',
          )}{' '}
          <a href={jobOriginalUrl(job.id)} target="_blank" rel="noreferrer">
            {t('Open full PDF ↗')}
          </a>
        </p>
        <div className="pdf-range-fields">
          <label>
            {t('First page')}
            <input
              name="start"
              type="number"
              inputMode="numeric"
              min={1}
              max={job.pageCount}
              step={1}
              required
              value={first}
              onChange={(event) => setFirst(event.currentTarget.value)}
            />
          </label>
          <label>
            {t('Last page')}
            <input
              name="end"
              type="number"
              inputMode="numeric"
              min={Math.max(1, Number(first))}
              max={job.pageCount}
              step={1}
              required
              defaultValue={job.pageRange?.end}
            />
          </label>
        </div>
        <button className="text-button retry-selected-pages" type="submit" disabled={disabled}>
          {t('Retry selected pages')}
        </button>
      </form>
    </details>
  );
}
