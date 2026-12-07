// The practice workspace owns the open score and coordinates its player, library and tools.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { getScanJobIfAvailable, validJobId } from './api/scorecraft';
import type { PdfPageRange, ScanJob } from './api/scorecraft';
import { t } from './i18n/catalogs/shell';
import { useLocale } from './i18n/react';
import { transposeXml } from './music';
import type { Score, ScoreNote } from './music';
import { sanitizeSession } from './practice/session';
import type { PracticeSession, RecentDocument } from './practice/session';
import { buildLibraryItems, displaySource, savedPracticePreview } from './app/library-items';
import type { LibraryItem, ResumeTarget } from './app/library-items';
import { configurePlayer } from './app/player-config';
import { measureIndexAt, practiceSummary, scoreBounds } from './app/score-helpers';
import type { ActiveDocument, Notice, Original, RetryablePdf } from './app/types';
import { useDocumentLibrary } from './app/useDocumentLibrary';
import { useHealth } from './app/useHealth';
import { useInstrumentArrangement } from './app/useInstrumentArrangement';
import { useKeyboardShortcuts } from './app/useKeyboardShortcuts';
import { useMeasureJump } from './app/useMeasureJump';
import { isCompactLayout, TOOLS_PANEL_ID, useMobileTools } from './app/useMobileTools';
import { usePassageSelection } from './app/usePassageSelection';
import { usePracticePlayer } from './app/usePracticePlayer';
import { usePracticeSettings } from './app/usePracticeSettings';
import { useScanJobs } from './app/useScanJobs';
import { useScoreCorrections } from './app/useScoreCorrections';
import { useScoreExport } from './app/useScoreExport';
import { useScoreOpening } from './app/useScoreOpening';
import { useBatchImport } from './app/useBatchImport';
import { usePreviewLeaveGuard } from './app/usePreviewLeaveGuard';
import { useShortcutsDialog } from './app/useShortcutsDialog';
import { CurrentPracticePanel } from './components/CurrentPracticePanel';
import { ExportPanel } from './components/ExportPanel';
import { Icon } from './components/Icon';
import { LibrarySidebar } from './components/LibrarySidebar';
import { Masthead } from './components/Masthead';
import { ReviewPanel } from './components/ReviewPanel';
import { ScoreDesk } from './components/ScoreDesk';
import { PreviewLeaveDialog } from './components/PreviewLeaveDialog';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { SoundSettings } from './components/SoundSettings';
import { Transport } from './components/Transport';

export default function App() {
  const locale = useLocale();
  const [score, setScore] = useState<Score | null>(null);
  const [source, setSource] = useState('');
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [libraryExpanded, setLibraryExpanded] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, storeBusy] = useState<string | (() => string)>('');
  const [dragging, setDragging] = useState(false);
  const [renderXml, setRenderXml] = useState('');
  const [original, setOriginal] = useState<Original | null>(null);
  const [recognitionWarnings, setRecognitionWarnings] = useState<string[]>([]);
  const [noteLocation, setNoteLocation] = useState<{ focusScore: boolean } | null>(null);
  const reviewRef = useRef<HTMLDetailsElement>(null);
  const originalRef = useRef<HTMLDetailsElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);

  // Async tasks and player callbacks read these refs instead of stale render state.
  const request = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const scoreRef = useRef<Score | null>(null);
  const activeRef = useRef<ActiveDocument | null>(null);
  const sessionRef = useRef<PracticeSession | null>(null);
  /** Suppress saves and player writes while a score is being activated. */
  const switchingRef = useRef(false);
  /** Effects and player callbacks use the latest save function. */
  const saveRef = useRef<() => void>(() => {});

  const library = useDocumentLibrary(setNotice);
  const scans = useScanJobs();
  const { ensureDocuments } = library;
  const { refreshScans } = scans;

  useEffect(() => {
    void ensureDocuments();
  }, [ensureDocuments]);
  useEffect(() => {
    void refreshScans();
  }, [locale, refreshScans]);

  const lastLocale = useRef(locale);
  useEffect(() => {
    if (lastLocale.current === locale) return;
    lastLocale.current = locale;
    setNotice(null);
    const jobId = activeRef.current?.jobId;
    if (!jobId || !validJobId(jobId)) return;
    const controller = new AbortController();
    void getScanJobIfAvailable(jobId, controller.signal).then((job) => {
      if (!controller.signal.aborted && activeRef.current?.jobId === jobId && job?.warnings) {
        setRecognitionWarnings(job.warnings);
      }
    });
    return () => controller.abort();
  }, [locale]);
  useEffect(() => {
    // On narrow screens the library sits above the score.
    if (activeDocumentId && isCompactLayout()) {
      document.getElementById('score-desk')?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }, [activeDocumentId]);

  const playback = usePracticePlayer({
    switchingRef,
    sessionRef,
    saveRef,
    librarySaver: library.librarySaver,
    request,
    scoreRef,
    setNotice,
  });
  const tools = useMobileTools(reviewRef);
  const { compactLayout, stackedLayout, mobileToolsOpen, setMobileToolsOpen, sheetOpen, openTools } = tools;
  const { health, healthError, refreshHealth } = useHealth();
  useEffect(() => {
    return () => {
      if (original?.url.startsWith('blob:')) URL.revokeObjectURL(original.url);
    };
  }, [original]);
  const shortcuts = useShortcutsDialog();
  const practice = usePracticeSettings({ score, player: playback.player, sessionRef, saveRef });
  const { tempo, transpose, loop, loopStart, loopEnd, muted, solo } = practice;
  const passage = usePassageSelection({ score, player: playback.player, practice });
  useEffect(() => {
    if (!score) {
      setRenderXml('');
      return;
    }
    try {
      setRenderXml(transpose === 0 ? score.xml : transposeXml(score.xml, transpose));
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Transposition failed: {reason}', { reason: e instanceof Error ? e.message : String(e) }),
      });
      setRenderXml(score.xml);
    }
  }, [score, transpose]);

  const currentMeasureIndex = measureIndexAt(score, playback.position);
  // The end is a distinct navigation stop, not the start of the last measure.
  const atEnd = !!score && playback.position >= score.totalBeats;
  const seek = playback.seek;
  const skipMeasure = useCallback(
    (direction: -1 | 1) => {
      if (!score || (atEnd && direction === 1)) return;
      const index = (atEnd ? score.measures.length : currentMeasureIndex) + direction;
      seek(score.measures[Math.max(0, index)]?.startBeat ?? score.totalBeats);
    },
    [atEnd, currentMeasureIndex, score, seek],
  );
  const jump = useMeasureJump({ score, currentMeasureIndex, seek: playback.seek });
  useKeyboardShortcuts({
    togglePlay: playback.togglePlay,
    score,
    skipMeasure,
    seek: playback.seek,
    showKeys: shortcuts.showKeys,
    compactLayout,
    mobileToolsOpen,
    setMetronome: practice.setMetronome,
    setLoop: practice.setLoop,
    openShortcuts: shortcuts.openFromKeyboard,
  });

  /** Save the score and session to the library and recent history. */
  function saveCurrent() {
    const active = activeRef.current;
    const current = scoreRef.current;
    const session = sessionRef.current;
    if (!active || !current || !session || switchingRef.current) return;
    const item: RecentDocument = {
      id: active.id,
      source: active.source,
      ...(active.jobId ? { jobId: active.jobId } : {}),
      title: current.title,
      composer: current.composer,
      xml: current.xml,
      opened: active.opened || Date.now(),
      session: { ...session, muted: [...session.muted], partInstruments: { ...session.partInstruments } },
    };
    library.saveDocument(item);
  }
  saveRef.current = saveCurrent;

  /**
   * Restore a different score's session, or preserve the current one after an edit or undo.
   * Player callbacks must not save a partially activated score.
   */
  function activate(
    next: Score,
    from: string,
    id: string,
    jobId?: string,
    preserve = false,
    restoredSession?: unknown,
    openedAt?: number,
  ) {
    if (activeRef.current && activeRef.current.id !== id) saveCurrent();
    const prior = preserve
      ? sessionRef.current
      : (restoredSession ?? library.recentRef.current.find((item) => item.id === id)?.session);
    const settings = sanitizeSession(prior, scoreBounds(next));
    if (!preserve) library.historySuppressed.current = false;
    switchingRef.current = true;
    try {
      playback.player.current?.stop();
      scoreRef.current = next;
      const opened = openedAt ?? (preserve && activeRef.current?.opened ? activeRef.current.opened : Date.now());
      activeRef.current = { id, source: from, opened, ...(jobId ? { jobId } : {}) };
      sessionRef.current = settings;
      configurePlayer(playback.player.current, next, settings);
      setScore(next);
      setSource(from);
      setActiveDocumentId(id);
      playback.setPosition(settings.position);
      playback.setPlaying(false);
      practice.applySession(settings, next);
      jump.resetForScore(next, settings.position);
      corrections.resetForScore(next, preserve);
      playback.resetCountIn();
      if (!preserve) {
        instruments.reset();
        exporter.reset();
      }
    } finally {
      switchingRef.current = false;
    }
    saveCurrent();
    if (!preserve) {
      library.rememberOpened(id);
      setNoteLocation(null);
      setLibraryExpanded(false);
      setMobileToolsOpen(false);
      setRecognitionWarnings([]);
    }
  }

  const corrections = useScoreCorrections({
    score,
    source,
    scoreRef,
    activeRef,
    activate,
    setNotice,
    currentMeasureIndex,
  });
  const instruments = useInstrumentArrangement({
    score,
    partInstruments: practice.partInstruments,
    setPartInstruments: practice.setPartInstruments,
    player: playback.player,
    sessionRef,
    saveCurrent,
    setNotice,
  });
  const exporter = useScoreExport(score, {
    tempo,
    transpose,
    followRepeats: practice.followRepeats,
    partInstruments: practice.partInstruments,
    solo,
    muted,
    loopStart,
    loopEnd,
  });
  const leaveGuard = usePreviewLeaveGuard({
    activeRef,
    scoreRef,
    libraryStates: library.libraryStates,
    previewBases: library.previewBases,
  });
  const opening = useScoreOpening({
    request,
    generation,
    activeRef,
    reviewRef,
    library,
    scans,
    health,
    saveCurrent,
    canReplaceActive: leaveGuard.canReplace,
    activate,
    openTools,
    setBusy: (message) => storeBusy(() => message),
    setNotice,
    setOriginal,
    setRecognitionWarnings,
  });

  // Several files at once: each becomes its own score, without replacing an open one.
  const batch = useBatchImport({
    health,
    library,
    scans,
    hasScore: () => !!scoreRef.current,
    openSavedDocument: opening.openSavedDocument,
    openScan: opening.openScan,
    setNotice,
  });

  /** Run an action that replaces the open score, after the user agrees to drop unsaved preview edits. */
  function guarded<Args extends unknown[]>(action: (...args: Args) => unknown) {
    return (...args: Args) => {
      void leaveGuard.confirmLeave().then((go) => {
        if (go) void action(...args);
      });
    };
  }
  useEffect(() => {
    // A reload or closed tab also drops edits that exist only in this page.
    const warn = (event: BeforeUnloadEvent) => {
      if (!leaveGuard.atRisk()) return;
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  });

  function showOriginal() {
    setMobileToolsOpen(false);
    if (originalRef.current) originalRef.current.open = true;
    requestAnimationFrame(() => {
      originalRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
      originalRef.current?.querySelector('summary')?.focus({ preventScroll: true });
    });
  }
  function locateNote(note: ScoreNote) {
    corrections.notes.selectNote(note.id);
    playback.seekForInspection(note.beat);
    setNoteLocation({ focusScore: sheetOpen });
    setMobileToolsOpen(false);
  }
  function showLibrary() {
    setMobileToolsOpen(false);
    setLibraryExpanded(true);
    requestAnimationFrame(() => {
      importButton.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
      importButton.current?.focus({ preventScroll: true });
    });
  }
  function retryLibrarySave(force = false) {
    const active = activeRef.current;
    if (!active) return;
    library.retrySave(active.id, force);
  }
  function openLibraryItem(item: LibraryItem) {
    if (item.scan) void opening.openScan(item.scan);
    else if (item.state === 'cached' && item.recent) void opening.openRecent(item.recent);
    else void opening.openSavedDocument(item.id);
  }
  const openLibraryItemSafely = guarded(openLibraryItem);
  const loadDemoSafely = guarded((repeatStudy?: boolean) => opening.loadDemo(repeatStudy));
  const importFileSafely = guarded((file: File) => opening.importFile(file));
  const openScanSafely = guarded((job: ScanJob) => opening.openScan(job));
  const retryWithoutCoverSafely = guarded((job: ScanJob) => opening.retryPdf(job));
  const retryPagesSafely = guarded((job: RetryablePdf, range: PdfPageRange) => opening.retryPdf(job, range));
  function practiceCurrentSegment() {
    if (!score) return;
    const start = currentMeasureIndex + 1;
    practice.setLoopStart(start);
    practice.setLoopEnd(Math.min(score.measures.length, start + 3));
    practice.setLoop(true);
  }
  function chooseFile() {
    fileInput.current?.click();
  }
  function drop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    importFiles([...e.dataTransfer.files]);
  }
  function changeFile(e: ChangeEvent<HTMLInputElement>) {
    importFiles([...(e.target.files ?? [])]);
    e.target.value = '';
  }
  function importFiles(files: File[]) {
    if (files.length > 1) void batch.importFiles(files);
    else if (files[0]) importFileSafely(files[0]);
  }

  const currentSaveState = activeDocumentId ? library.saveStates[activeDocumentId] : undefined;
  const reviewWarnings = [...new Set([...(score?.warnings ?? []), ...recognitionWarnings])];
  const libraryDocuments = useMemo(
    () =>
      buildLibraryItems(
        library.recent,
        library.savedDocuments,
        library.saveStates,
        library.librarySnapshots.current,
        scans.scanJobs,
      ),
    [library.recent, library.savedDocuments, library.saveStates, library.librarySnapshots, scans.scanJobs],
  );
  const lastOpened =
    library.sessionReady && !score
      ? libraryDocuments.find((item) => item.id === library.lastOpenedId && !item.scan)
      : undefined;
  const resumeTarget: ResumeTarget | undefined = lastOpened && {
    item: lastOpened,
    practice:
      !library.draftStorageError && !library.libraryError
        ? savedPracticePreview(
            library.savedDocuments.find((item) => item.id === lastOpened.id)?.practicePreview,
            library.librarySnapshots.current.get(lastOpened.id)?.session,
          )
        : undefined,
  };
  const summary = practiceSummary({ score, solo, muted, loop, loopStart, loopEnd, transpose });
  const quickLoopLength = score ? Math.min(4, score.measures.length - currentMeasureIndex) : 0;

  return (
    <div
      className={`app ${score ? 'has-score' : 'empty-desk'} ${dragging ? 'is-dragging' : ''} ${mobileToolsOpen ? 'mobile-tools-open' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={drop}
    >
      <a className="skip-link" href="#score-desk">
        {t('Skip to score')}
      </a>
      <input
        ref={fileInput}
        type="file"
        multiple
        className="sr-only"
        accept=".xml,.musicxml,.mxl,.pdf,.png,.jpg,.jpeg"
        onChange={changeFile}
        aria-label={t('Import score file')}
      />
      <Masthead inert={sheetOpen} locale={locale} onToggleShortcuts={shortcuts.toggleKeys} />
      <div className="workspace">
        <LibrarySidebar
          hasScore={!!score}
          hasResumeTarget={!!resumeTarget}
          firstUseOnStand={!stackedLayout && !score && !resumeTarget}
          expanded={libraryExpanded}
          onToggleExpanded={() => setLibraryExpanded((value) => !value)}
          inert={sheetOpen}
          importButtonRef={importButton}
          onChooseFile={chooseFile}
          documents={libraryDocuments}
          resumeTarget={stackedLayout ? resumeTarget : undefined}
          opening={!!busy}
          activeDocumentId={activeDocumentId}
          libraryError={library.libraryError}
          draftStorageError={library.draftStorageError}
          sessionReady={library.sessionReady}
          onRefreshLibrary={() => {
            void library.refreshLibrary();
            void scans.refreshScans();
          }}
          onOpenDocument={openLibraryItemSafely}
          onLoadDemo={loadDemoSafely}
          hasRecent={library.recent.length > 0 || !!library.lastOpenedId}
          onClearHistory={library.clearHistory}
          scans={scans}
          onOpenScan={openScanSafely}
          onRetryWithoutCover={retryWithoutCoverSafely}
          onRetryPages={retryPagesSafely}
          onDeleteScan={(job) =>
            void scans.deleteScan(job, (jobId) => {
              setOriginal((current) => (current?.jobId === jobId ? null : current));
              setNotice({
                kind: 'info',
                text: t(
                  'The scan and its original were deleted. You can still practice and export your corrected score from the local library or browser.',
                ),
              });
            })
          }
          health={health}
          healthError={healthError}
          onRefreshHealth={() => void refreshHealth()}
        />
        <ScoreDesk
          firstUseOnStand={!stackedLayout && !score && !resumeTarget}
          inert={sheetOpen}
          score={score}
          resumeTarget={!stackedLayout ? resumeTarget : undefined}
          onResume={openLibraryItemSafely}
          source={source ? displaySource(source, activeRef.current?.jobId) : t('No score imported')}
          renderXml={renderXml}
          position={playback.position}
          playing={playback.playing}
          currentMeasureIndex={currentMeasureIndex}
          followMode={practice.followMode}
          onFollowModeChange={practice.setFollowMode}
          followEnabled={practice.followEnabled}
          onToggleFollow={() => practice.setFollowEnabled((value) => !value)}
          metadata={corrections.metadata}
          saveState={currentSaveState}
          onRetrySave={retryLibrarySave}
          onBackedUp={leaveGuard.noteBackup}
          scanRetention={scans.scanRetention}
          onShowLibrary={showLibrary}
          notice={notice}
          onDismissNotice={() => setNotice(null)}
          onRetryPages={retryPagesSafely}
          busy={typeof busy === 'function' ? busy() : busy}
          onCancelWaiting={opening.cancelWaiting}
          original={original}
          originalRef={originalRef}
          onShowOriginal={showOriginal}
          onOpenReview={() => openTools('review')}
          reviewWarningCount={reviewWarnings.length}
          noteLocation={noteLocation}
          onSeek={playback.seek}
          passage={passage}
          onChooseFile={chooseFile}
          onLoadDemo={loadDemoSafely}
        />
        {score && (
          <aside className="inspector" aria-label={t('Practice settings and note corrections')}>
            <Transport
              inert={sheetOpen}
              score={score}
              playback={playback}
              currentMeasureIndex={currentMeasureIndex}
              tempo={tempo}
              onTempoChange={practice.setTempo}
              practiceSummary={summary.text}
              loop={loop}
              onEndLoop={() => practice.setLoop(false)}
              allPartsMuted={summary.allPartsMuted}
              onHearAllParts={practice.hearAllParts}
              practiceTriggerRef={tools.practiceTriggerRef}
              onOpenTools={openTools}
              onSkipMeasure={skipMeasure}
            />
            <div
              ref={tools.toolsRef}
              id={TOOLS_PANEL_ID}
              className="inspector-settings"
              role={sheetOpen ? 'dialog' : undefined}
              aria-modal={sheetOpen ? true : undefined}
              aria-label={sheetOpen ? t('Practice and tools') : undefined}
              inert={compactLayout && !mobileToolsOpen ? true : undefined}
              tabIndex={-1}
            >
              <div className="mobile-tools-header">
                <h2>{t('Practice and tools')}</h2>
                <button
                  className="text-button"
                  aria-label={t('Close practice tools')}
                  onClick={() => setMobileToolsOpen(false)}
                >
                  {t('Back to score')} ×
                </button>
              </div>
              <CurrentPracticePanel
                score={score}
                practice={practice}
                jump={jump}
                quickLoopLength={quickLoopLength}
                onPracticeCurrentSegment={practiceCurrentSegment}
              />
              <SoundSettings
                score={score}
                partInstruments={practice.partInstruments}
                instruments={instruments}
                audioReady={playback.audioState === 'ready'}
                onToggleShortcuts={shortcuts.toggleKeys}
              />
              <ReviewPanel
                reviewRef={reviewRef}
                score={score}
                original={original}
                scanJobId={activeRef.current?.jobId}
                onShowOriginal={showOriginal}
                onLocateNote={locateNote}
                reviewWarnings={reviewWarnings}
                currentMeasureIndex={currentMeasureIndex}
                corrections={corrections}
              />
              <ExportPanel score={score} exporter={exporter} onHearAllParts={practice.hearAllParts} />
            </div>
          </aside>
        )}
      </div>
      {sheetOpen && (
        <div className="mobile-tools-backdrop" onClick={() => setMobileToolsOpen(false)} aria-hidden="true" />
      )}
      {dragging && (
        <div className="drop-overlay">
          <Icon name="upload" size={42} />
          <h2>{t('Drop your score here')}</h2>
          <p>MusicXML / MXL / PDF / PNG / JPEG</p>
        </div>
      )}
      {shortcuts.showKeys && <ShortcutsDialog onClose={shortcuts.closeKeys} />}
      {leaveGuard.asking && score && (
        <PreviewLeaveDialog
          score={score}
          onBackedUp={leaveGuard.noteBackup}
          onStay={leaveGuard.stay}
          onLeave={leaveGuard.leave}
        />
      )}
    </div>
  );
}
