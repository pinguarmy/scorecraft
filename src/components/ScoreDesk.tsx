import { t } from '../i18n/catalogs/library-ui';
import { t as desktopText } from '../i18n/catalogs/desktop-downloads';
import { lazy, Suspense, useState } from 'react';
import type { RefObject } from 'react';
import { t as sizeText } from '../i18n/catalogs/library-size';
import type { Score } from '../music';
import type { LibrarySaveState } from '../practice/library';
import { formatMiB } from '../practice/library-size';
import type { PdfPageRange } from '../api/scorecraft';
import type { Notice, Original, RetryablePdf } from '../app/types';
import type { LibraryItem, ResumeTarget } from '../app/library-items';
import { isDesktopApp } from '../app/engine-guidance';
import { downloadScoreBackup } from '../app/useScoreExport';
import type { PassageSelection } from '../app/usePassageSelection';
import type { ScoreCorrections } from '../app/useScoreCorrections';
import { Icon } from './Icon';
import { PdfRangeRetry } from './PdfRangeRetry';
import { ResumePractice } from './ResumePractice';
import '../styles/library-size.css';

const ScoreView = lazy(() => import('./ScoreView'));

type FollowMode = 'scroll' | 'page';

type Props = {
  /** Disable the score desk while the narrow-screen tools dialog is open. */
  inert: boolean;
  score: Score | null;
  resumeTarget?: ResumeTarget;
  onResume: (item: LibraryItem) => void;
  source: string;
  renderXml: string;
  position: number;
  playing: boolean;
  tempo: number;
  transpose: number;
  currentMeasureIndex: number;
  followMode: FollowMode;
  onFollowModeChange: (mode: FollowMode) => void;
  followEnabled: boolean;
  onToggleFollow: () => void;
  metadata: ScoreCorrections['metadata'];
  saveState: LibrarySaveState | undefined;
  onRetrySave: (force: boolean) => void;
  /** Called with the XML of each MusicXML backup the user downloads. */
  onBackedUp: (xml: string) => void;
  /** Scan retention period reported by the local server, in days. */
  scanRetention: number;
  onShowLibrary: () => void;
  notice: Notice;
  onDismissNotice: () => void;
  onRetryPages: (job: RetryablePdf, range: PdfPageRange) => void;
  busy: string;
  onCancelWaiting: () => void;
  original: Original | null;
  originalRef: RefObject<HTMLDetailsElement | null>;
  onShowOriginal: () => void;
  onOpenReview: () => void;
  reviewWarningCount: number;
  noteLocation: { focusScore: boolean } | null;
  onSeek: (beat: number) => void;
  passage: PassageSelection;
  onChooseFile: () => void;
  onLoadDemo: () => void;
};

/** The score, its metadata, and controls for viewing it alongside the original. */
export function ScoreDesk(props: Props) {
  const { score, original } = props;
  const keyLabel = props.transpose
    ? t(Math.abs(props.transpose) === 1 ? '{amount} semitone' : '{amount} semitones', {
        amount: `${props.transpose > 0 ? '+' : ''}${props.transpose}`,
      })
    : t('Original key');
  return (
    <main id="score-desk" className="desk" tabIndex={-1} inert={props.inert ? true : undefined}>
      <div className="desk-topline">
        <span className="eyebrow">{t('PRACTICE')}</span>
        <span>
          {score
            ? t('Measures: {measures} · Parts: {parts}', { measures: score.measures.length, parts: score.parts.length })
            : t('One score for a quiet afternoon')}
        </span>
      </div>
      {!props.resumeTarget && (
        <div className="score-heading">
          <div>
            <div className="score-source">{score ? props.source : t('Your next score')}</div>
            <h2>{score?.title || t('Hear your score.')}</h2>
            <p>{score ? score.composer || t('Composer not listed') : t('Read, listen, and make corrections here.')}</p>
            {score && (
              <button
                className="text-button edit-metadata-button"
                aria-expanded={props.metadata.editing}
                onClick={props.metadata.toggleEditor}
              >
                {t('Edit score title')}
              </button>
            )}
          </div>
          {score && (
            <button
              className="icon-button print-button"
              onClick={() => window.print()}
              aria-label={t('Print current score')}
              title={t('Print current score')}
            >
              <Icon name="print" />
            </button>
          )}
        </div>
      )}
      {score && (
        <SaveStatus
          score={score}
          saveState={props.saveState}
          onRetrySave={props.onRetrySave}
          onBackedUp={props.onBackedUp}
          scanRetention={props.scanRetention}
        />
      )}
      {score && (
        <div className="score-follow-controls">
          <button className="text-button return-library-button" onClick={props.onShowLibrary}>
            {t('Library and import')}
          </button>
          <label htmlFor="follow-mode">{t('Follow mode')}</label>
          <select
            id="follow-mode"
            value={props.followMode}
            onChange={(e) => props.onFollowModeChange(e.target.value === 'page' ? 'page' : 'scroll')}
          >
            <option value="scroll">{t('Scroll vertically')}</option>
            <option value="page">{t('Turn pages horizontally')}</option>
          </select>
          <button
            className={`toggle-row ${props.followEnabled ? 'enabled' : ''}`}
            aria-label={t('Auto-follow score')}
            aria-pressed={props.followEnabled}
            onClick={props.onToggleFollow}
          >
            <span>{t('Auto-follow score')}</span>
            <span className="switch" />
          </button>
        </div>
      )}
      {score && props.metadata.editing && <MetadataForm metadata={props.metadata} />}
      {props.notice && (
        <div className={`notice ${props.notice.kind}`} role={props.notice.kind === 'error' ? 'alert' : 'status'}>
          <div className="notice-body">
            <span>{props.notice.text}</span>
            {props.notice.failedPdf && (
              <PdfRangeRetry
                key={props.notice.failedPdf.id}
                job={props.notice.failedPdf}
                initiallyOpen={!!props.notice.failedPdf.pageRange}
                disabled={!!props.busy}
                onRetry={props.onRetryPages}
              />
            )}
          </div>
          <button className="icon-button" aria-label={t('Dismiss notice')} onClick={props.onDismissNotice}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      {props.busy && (
        <div className="job-status" role="status">
          <span className="job-indicator" />
          <span>{props.busy}</span>
          <button className="text-button" onClick={props.onCancelWaiting}>
            {t('Stop waiting')}
          </button>
        </div>
      )}
      {original && <OriginalPreview original={original} originalRef={props.originalRef} />}
      {score && (
        <div className="review-notice">
          <button className="text-button" onClick={props.onOpenReview}>
            {props.reviewWarningCount
              ? t('Review and original · {count} to review', { count: props.reviewWarningCount })
              : t('Review and original')}
          </button>
          {original && (
            <button className="text-button" onClick={props.onShowOriginal}>
              {t('Compare with original ↗')}
            </button>
          )}
        </div>
      )}
      <div className={`score-paper ${score ? 'has-score' : ''}`}>
        {!props.resumeTarget && (
          <div className="paper-meta">
            <span>{score ? t('SCORE') : t('Empty music stand')}</span>
            <span>{score ? `${keyLabel} · ${props.tempo} BPM` : t('Start when you’re ready')}</span>
          </div>
        )}
        {score ? (
          <Suspense
            fallback={
              <div className="score-render-message" role="status">
                {t('Loading score renderer…')}
              </div>
            }
          >
            <ScoreView
              xml={props.renderXml}
              measures={score.measures}
              position={props.position}
              playing={props.playing}
              followMode={props.followMode}
              followEnabled={props.followEnabled}
              noteLocation={props.noteLocation}
              onSeek={props.onSeek}
              passage={props.passage}
            />
          </Suspense>
        ) : (
          <EmptyScore
            onChooseFile={props.onChooseFile}
            onLoadDemo={props.onLoadDemo}
            resumeTarget={props.resumeTarget}
            onResume={props.onResume}
            opening={!!props.busy}
          />
        )}
        <div className="paper-footer">
          <span>{t('ScoreCraft')}</span>
          <span>
            {score
              ? t('Measure {current} of {total}', {
                  current: props.currentMeasureIndex + 1,
                  total: score.measures.length,
                })
              : t('YOUR PERSONAL PRACTICE DESK')}
          </span>
        </div>
      </div>
    </main>
  );
}

type SaveStatusProps = {
  score: Score;
  saveState: LibrarySaveState | undefined;
  onRetrySave: (force: boolean) => void;
  onBackedUp: (xml: string) => void;
  scanRetention: number;
};

/**
 * A freshly opened library copy has no save state until its content or settings change,
 * or the saver finishes clearing the IndexedDB outbox. Other imports start in the saving state.
 */
function SaveStatus({ score, saveState, onRetrySave, onBackedUp, scanRetention }: SaveStatusProps) {
  // Name of the file just downloaded for this exact XML. It confirms a file copy, never a library save.
  const [downloaded, setDownloaded] = useState<{ xml: string; name: string } | null>(null);
  const status = saveState?.status;
  const tooLarge = status === 'too-large' ? saveState?.tooLarge : undefined;
  const practiceOnly = status === 'too-large' || status === 'preview';
  const canBackup = practiceOnly || status === 'error' || status === 'conflict';
  /** The exact corrected score held in memory, without practice transposition, always as UTF-8. */
  function downloadBackup() {
    setDownloaded({ xml: score.xml, name: downloadScoreBackup(score) });
    onBackedUp(score.xml);
  }
  const backupButton = canBackup && (
    <button
      className={practiceOnly ? 'button ink save-backup-button' : 'text-button save-backup-button'}
      onClick={downloadBackup}
    >
      {sizeText('Download MusicXML backup')}
    </button>
  );
  const downloadNote = canBackup && downloaded?.xml === score.xml && (
    <small className="save-backup-note" role="status">
      {sizeText('Downloaded {name}. This is a file copy; it does not change the library.', { name: downloaded.name })}
    </small>
  );
  const practiceBackup = (
    <div className="save-backup-actions">
      {backupButton}
      <small>{sizeText('Includes your corrections. Practice transposition is not applied.')}</small>
    </div>
  );
  if (status === 'preview') {
    return (
      <div className="library-save-status preview" role="status" aria-live="polite">
        <span>{t('Saved copy only. Changes you make here will not be saved to the library.')}</span>
        {practiceBackup}
        {downloadNote}
      </div>
    );
  }
  if (status === 'too-large' && tooLarge) {
    return (
      <div className="library-save-status too-large" role="status" aria-live="polite">
        <strong className="practice-only-flag">{sizeText('Practice only. Not saved to your library.')}</strong>
        <span>
          {sizeText(
            'This score is {size} MiB of MusicXML. The library saves up to {limit} MiB, so it cannot be kept there.',
            { size: formatMiB(tooLarge.bytes), limit: formatMiB(tooLarge.limit) },
          )}
        </span>
        {tooLarge.earlierSaved && (
          <span>
            {sizeText(
              'The library still holds an earlier, smaller version of this score. It does not include your latest changes.',
            )}
          </span>
        )}
        <span>
          {sizeText(
            'You can keep practicing and editing here. Download the MusicXML now to keep this score and your corrections.',
          )}
        </span>
        {practiceBackup}
        {downloadNote}
        {saveState?.outboxError && <small className="outbox-warning">{saveState.outboxError}</small>}
      </div>
    );
  }
  return (
    <div className={`library-save-status ${saveState?.status || ''}`} role="status" aria-live="polite">
      <span>
        {saveState?.status === 'saved'
          ? t('Saved to local library')
          : saveState?.status === 'conflict'
            ? t('Save conflict: {detail}', { detail: saveState.error || t('Another window updated this score.') })
            : saveState?.status === 'error'
              ? t('Save failed: {detail}', { detail: saveState.error || t('Check the local service.') })
              : saveState?.status === 'saving'
                ? t('Saving…')
                : t('Matches the local library copy')}
      </span>
      {backupButton}
      {(saveState?.status === 'error' || saveState?.status === 'conflict') && (
        <button className="text-button" onClick={() => onRetrySave(saveState?.status === 'conflict')}>
          {saveState?.status === 'conflict' ? t('Overwrite saved copy') : t('Retry save')}
        </button>
      )}
      {downloadNote}
      {saveState?.outboxError && <small className="outbox-warning">{saveState.outboxError}</small>}
      {score.xml.length > 350_000 && (
        <small>
          {t(
            'This score is too large for recent history. Check the local library status above to see if it was saved. The scan archive keeps originals for {days} days.',
            { days: scanRetention },
          )}
        </small>
      )}
    </div>
  );
}

/** Edits user-provided metadata without translating it. */
function MetadataForm({ metadata }: { metadata: ScoreCorrections['metadata'] }) {
  return (
    <form
      className="metadata-form"
      onSubmit={(e) => {
        e.preventDefault();
        void metadata.save();
      }}
    >
      <label>
        {t('Score title')}
        <input
          name="score-title"
          value={metadata.titleDraft}
          maxLength={200}
          onChange={(e) => metadata.setTitleDraft(e.target.value)}
        />
      </label>
      <label>
        {t('Composer')}
        <input
          name="score-composer"
          value={metadata.composerDraft}
          maxLength={200}
          onChange={(e) => metadata.setComposerDraft(e.target.value)}
        />
      </label>
      <div>
        <button className="button ink" type="submit">
          {t('Save title and composer')}
        </button>
        <button className="text-button" type="button" onClick={() => metadata.setEditing(false)}>
          {t('Cancel')}
        </button>
      </div>
    </form>
  );
}

type OriginalPreviewProps = { original: Original; originalRef: RefObject<HTMLDetailsElement | null> };

/** Collapsible preview of the original PDF or image. */
function OriginalPreview({ original, originalRef }: OriginalPreviewProps) {
  const desktop = isDesktopApp();
  return (
    <details ref={originalRef} className="original-preview">
      <summary>
        {t('View original score')} <span>{original.name}</span>
      </summary>
      <div className="original-toolbar">
        <span>
          {original.jobId
            ? t(
                'This original comes from the local scan archive. You can view it until the scan expires or you delete it.',
              )
            : t(
                'This preview is only available on this page. Once recognition finishes, you can reopen the original from the scan archive.',
              )}
        </span>
        {desktop ? (
          <a href={original.url} download={original.name.replace(/[\\/:*?"<>|]/g, '_')}>
            {desktopText('Save a copy of the original')}
          </a>
        ) : (
          <a href={original.url} target="_blank" rel="noreferrer">
            {t('Open original in a new tab ↗')}
          </a>
        )}
      </div>
      {original.pdf ? (
        <object
          data={original.url}
          type="application/pdf"
          aria-label={t('Original PDF: {name}', { name: original.name })}
        >
          <p>
            {desktop
              ? desktopText('If the PDF preview is unavailable, save a copy and open it in your PDF viewer.')
              : t('This browser cannot display the PDF here. Use the link above to open the original.')}
          </p>
        </object>
      ) : (
        <img src={original.url} alt={t('Original score image: {name}', { name: original.name })} />
      )}
    </details>
  );
}

/** Shown until the user opens a score. */
function EmptyScore({
  onChooseFile,
  onLoadDemo,
  resumeTarget,
  onResume,
  opening,
}: {
  onChooseFile: () => void;
  onLoadDemo: () => void;
  resumeTarget?: ResumeTarget;
  onResume: (item: LibraryItem) => void;
  opening: boolean;
}) {
  return (
    <div className="empty-score">
      {resumeTarget ? (
        <ResumePractice target={resumeTarget} onOpen={onResume} disabled={opening} />
      ) : (
        <>
          <div className="empty-staff" aria-hidden="true">
            <span>𝄞</span>
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <span className="eyebrow">{t('THE FIRST NOTE IS YOURS')}</span>
          <h3>{t('Put a score on the stand.')}</h3>
          <p>
            {t('Open a MusicXML file or scan a paper score.')}
            <br />
            {t('No file yet? Listen to our original sample.')}
          </p>
        </>
      )}
      <div className="empty-actions">
        <button className={`button ${resumeTarget ? 'quiet' : 'ink'}`} onClick={() => onChooseFile()}>
          <Icon name="upload" />
          {t('Choose a score')}
        </button>
        <button className="button quiet" onClick={() => onLoadDemo()}>
          {t('Open First Light')} <span>↗</span>
        </button>
      </div>
      {!resumeTarget && (
        <span className="empty-footnote">
          {t('The sample opens only when you choose it. It never replaces a scan result.')}
        </span>
      )}
    </div>
  );
}
