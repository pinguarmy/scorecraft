import { t } from '../i18n/catalogs/library-ui';
import { t as discovery } from '../i18n/catalogs/library-discovery';
import { useLibraryDiscovery } from '../app/useLibraryDiscovery';
import '../styles/library-discovery.css';
import type { RefObject } from 'react';
import type { Health, PdfPageRange, ScanJob } from '../api/scorecraft';
import type { RetryablePdf } from '../app/types';
import { libraryItemDetail, libraryItemStateLabels } from '../app/library-items';
import type { LibraryItem, ResumeTarget } from '../app/library-items';
import type { ScanJobsState } from '../app/useScanJobs';
import { enginePanelCopy, isDesktopApp } from '../app/engine-guidance';
import { Icon } from './Icon';
import { ResumePractice } from './ResumePractice';
import { ScanArchive } from './ScanArchive';

type Props = {
  hasScore: boolean;
  hasResumeTarget: boolean;
  firstUseOnStand: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
  /** Disable the library while the narrow-screen tools dialog is open. */
  inert: boolean;
  importButtonRef: RefObject<HTMLButtonElement | null>;
  onChooseFile: () => void;
  documents: LibraryItem[];
  resumeTarget?: ResumeTarget;
  opening: boolean;
  activeDocumentId: string | null;
  libraryError: string;
  draftStorageError: boolean;
  sessionReady: boolean;
  onRefreshLibrary: () => void;
  onOpenDocument: (item: LibraryItem) => void;
  onLoadDemo: (repeatStudy?: boolean) => void;
  hasRecent: boolean;
  onClearHistory: () => void;
  scans: ScanJobsState;
  onOpenScan: (job: ScanJob) => void;
  onRetryWithoutCover: (job: ScanJob) => void;
  onRetryPages: (job: RetryablePdf, range: PdfPageRange) => void;
  onDeleteScan: (job: ScanJob) => void;
  health: Health | null;
  healthError: boolean;
  onRefreshHealth: () => void;
};

/** Local library, import controls, demos, and library settings. */
export function LibrarySidebar(props: Props) {
  const { hasScore, hasResumeTarget, firstUseOnStand, expanded, documents, activeDocumentId, scans } = props;
  const desktop = isDesktopApp();
  const found = useLibraryDiscovery(documents);
  const firstUseHere = !hasScore && !hasResumeTarget && !firstUseOnStand;

  return (
    <aside
      className={`library score-first-library ${hasScore ? 'has-active-score' : ''} ${expanded ? 'expanded' : ''}`}
      aria-label={t('Library and import')}
      inert={props.inert ? true : undefined}
    >
      <button className="mobile-library-toggle" aria-expanded={!hasScore || expanded} onClick={props.onToggleExpanded}>
        {t('My scores and import')} <span aria-hidden="true">{expanded ? '−' : '+'}</span>
      </button>
      {hasScore && <LibraryWarnings libraryError={props.libraryError} draftStorageError={props.draftStorageError} />}
      <div className="library-content">
        {props.resumeTarget && (
          <ResumePractice target={props.resumeTarget} onOpen={props.onOpenDocument} disabled={props.opening} />
        )}
        {firstUseHere ? (
          <FirstScoreActions
            onChooseFile={props.onChooseFile}
            onLoadDemo={props.onLoadDemo}
            importButtonRef={props.importButtonRef}
          />
        ) : (
          !firstUseOnStand && (
            <div className="library-import-actions">
              <button ref={props.importButtonRef} className="button quiet import-button" onClick={props.onChooseFile}>
                <Icon name="upload" />
                {t('Import score')}
              </button>
              <p className="drop-hint">{t('Or drop files here')}</p>
            </div>
          )
        )}
        <section className="my-library">
          <div className="section-heading">
            <h2>{t('My scores')}</h2>
            <span className="small-count">{documents.length}</span>
          </div>
          <button className="text-button" aria-label={t('Refresh my scores')} onClick={props.onRefreshLibrary}>
            {t('Refresh scores ↻')}
          </button>
          {!hasScore && (
            <LibraryWarnings libraryError={props.libraryError} draftStorageError={props.draftStorageError} />
          )}
          {found.searchable && (
            <div className="library-search">
              <label htmlFor="library-search-input">{discovery('Find a score')}</label>
              <input
                id="library-search-input"
                type="search"
                value={found.query}
                placeholder={discovery('Search by title, composer or file name')}
                autoComplete="off"
                onChange={(e) => found.setQuery(e.target.value)}
              />
              {found.filtering && (
                <p className="library-search-status" role="status">
                  {found.visible.length
                    ? discovery('Showing {shown} of {total} scores', {
                        shown: found.visible.length,
                        total: documents.length,
                      })
                    : discovery('No score matches “{query}”.', { query: found.query.trim() })}
                </p>
              )}
              {found.filtering && (
                <button
                  className="text-button library-search-clear"
                  onClick={() => {
                    found.setQuery('');
                    document.getElementById('library-search-input')?.focus();
                  }}
                >
                  {discovery('Clear search')}
                </button>
              )}
            </div>
          )}
          <ul className="saved-document-list" aria-busy={!props.sessionReady}>
            {found.visible.map((item) => (
              <li key={item.id} data-document-id={item.id}>
                <button
                  className={activeDocumentId === item.id ? 'recent-item active' : 'recent-item'}
                  disabled={!props.sessionReady || item.state === 'scanning'}
                  aria-label={t('Open score: {title}', { title: item.title })}
                  aria-describedby={libraryItemDetail(item) ? `score-detail-${item.id}` : undefined}
                  aria-current={activeDocumentId === item.id ? 'true' : undefined}
                  onClick={() => props.onOpenDocument(item)}
                >
                  <Icon name="file" />
                  <span>
                    <strong>{item.title}</strong>
                    <small className={item.state === 'unsaved' ? 'library-state-unsaved' : undefined}>
                      {libraryItemStateLabels[item.state]}
                      {item.jobId && scans.scanJobs.some((job) => job.id === item.jobId)
                        ? ` · ${t('Includes archived scan')}`
                        : ''}
                    </small>
                    {libraryItemDetail(item) && (
                      <small id={`score-detail-${item.id}`} className="library-detail">
                        {libraryItemDetail(item)}
                      </small>
                    )}
                  </span>
                  {item.state === 'unsaved' && <span className="unsaved-badge">{t('Unsaved')}</span>}
                </button>
              </li>
            ))}
          </ul>
          {!documents.length && (
            <p className="recent-empty">
              {props.sessionReady ? t('Scores you open will appear here.') : t('Restoring your local library…')}
            </p>
          )}
        </section>
        {!firstUseHere && !firstUseOnStand && (
          <details className="sample-scores">
            <summary>{t('Sample scores')}</summary>
            <SampleScoreButtons onLoadDemo={props.onLoadDemo} />
          </details>
        )}
        <details className="library-management">
          <summary>{t('Library settings and import help')}</summary>
          <p className="micro-copy">
            {t(
              'Scores stay in your local library. The scan archive keeps originals for {days} days. Recent history is not a full backup.',
              { days: scans.scanRetention },
            )}
          </p>
          {props.hasRecent && (
            <button className="text-button clear-history" onClick={props.onClearHistory}>
              {t('Clear local history')}
            </button>
          )}
          <ScanArchive
            scans={scans}
            onOpenScan={props.onOpenScan}
            onRetryWithoutCover={props.onRetryWithoutCover}
            onRetryPages={props.onRetryPages}
            onDeleteScan={props.onDeleteScan}
          />
          <EnginePanel
            health={props.health}
            healthError={props.healthError}
            desktop={desktop}
            onRefresh={props.onRefreshHealth}
          />
          <div className="library-foot">
            {t('No cloud uploads · No account needed')}
            <br />
            <span>{t('LOCAL-FIRST, NOTE BY NOTE.')}</span>
          </div>
          <details className="about-panel">
            <summary>{t('About ScoreCraft · AGPL-3.0')}</summary>
            <p>
              {t(
                'ScoreCraft is licensed under AGPL-3.0-or-later, without warranty. Check recognition and playback against the original score.',
              )}
            </p>
            <p>
              <a
                href="/api/license"
                target={desktop ? undefined : '_blank'}
                rel={desktop ? undefined : 'noreferrer'}
                download={desktop ? 'ScoreCraft-LICENSE.txt' : undefined}
              >
                {desktop ? t('Download the full license') : t('Read the full license ↗')}
              </a>
              <br />
              <a href="/api/source" download>
                {t('Download the source for this version')}
              </a>
            </p>
            <p>
              {t(
                'Scores and practice settings save automatically to your local library. If a save fails, you can retry. Recent history keeps up to four scores of up to 350,000 characters each in this browser. Clearing history leaves saved scores in the library. Only Audiveris on this device receives scanned files. The archive keeps original images and PDFs for {days} days. Reopening a score does not start playback.',
                { days: scans.scanRetention },
              )}
            </p>
          </details>
        </details>
      </div>
    </aside>
  );
}

function LibraryWarnings({ libraryError, draftStorageError }: Pick<Props, 'libraryError' | 'draftStorageError'>) {
  return (
    <>
      {libraryError && (
        <p className="scan-error" role="status">
          {libraryError}
        </p>
      )}
      {draftStorageError && (
        <p className="scan-error" role="status">
          {t(
            'Browser drafts are unavailable. You can still open saved copies to practice. Restore browser storage and reload to recover drafts.',
          )}
        </p>
      )}
    </>
  );
}

type DemoAction = (repeatStudy?: boolean) => void;

function SampleScoreButtons({ onLoadDemo }: { onLoadDemo: DemoAction }) {
  return (
    <div className="sample-actions">
      <button className="button quiet" onClick={() => onLoadDemo()}>
        {t('Try a sample score')}
      </button>
      <button className="repeat-demo-link text-button" onClick={() => onLoadDemo(true)}>
        {t('Try the repeat practice sample ↗')}
      </button>
    </div>
  );
}

/** First-use controls render on the stand or above the stacked library, never both. */
export function FirstScoreActions({
  onChooseFile,
  onLoadDemo,
  importButtonRef,
}: {
  onChooseFile: () => void;
  onLoadDemo: DemoAction;
  importButtonRef?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <div className="first-score-actions">
      <h1>{t('Start with a score')}</h1>
      <p className="first-score-formats">{t('Open MusicXML or MXL, or scan a PDF or image.')}</p>
      <button ref={importButtonRef} className="button primary import-button" onClick={onChooseFile}>
        <Icon name="upload" />
        {t('Import score')}
      </button>
      <p className="drop-hint">{t('Or drop files here')}</p>
      <SampleScoreButtons onLoadDemo={onLoadDemo} />
    </div>
  );
}

type EnginePanelProps = { health: Health | null; healthError: boolean; desktop: boolean; onRefresh: () => void };

/** Only source installations need the setup command; desktop builds bundle Audiveris. */
function EnginePanel({ health, healthError, desktop, onRefresh }: EnginePanelProps) {
  const copy = enginePanelCopy({ health, healthError, desktop });
  return (
    <div className="engine-panel">
      <div className="engine-heading">
        <span className={`status-dot ${health?.engine.available ? 'ready' : ''}`} />
        <strong>{copy.title}</strong>
        <button className="text-button" onClick={onRefresh} aria-label={t('Check the recognition service again')}>
          ↻
        </button>
      </div>
      <p>{copy.description}</p>
      {copy.showSetup && health && (
        <details>
          <summary>{t('How to enable scan recognition')}</summary>
          <p>{health.engine.detail || t('Run npm run setup:omr, then restart the local service.')}</p>
          <code>npm run setup:omr</code>
        </details>
      )}
    </div>
  );
}
