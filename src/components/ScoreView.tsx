import { t } from '../i18n/catalogs/library-ui';
import { useLocale } from '../i18n/react';
import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import type { MouseEvent } from 'react';
import { OpenSheetMusicDisplay, CursorType } from 'opensheetmusicdisplay';
import { countOpenOctaveShifts, syncSourceCursor, alignCursorToSvg } from './render-compat';
import type { CanonicalMeasure } from './render-compat';
import {
  arrangeScorePages,
  currentScorePage,
  followScorePosition,
  freshFollowState,
  showScorePage,
} from './score-follow';
import type { FollowMode } from './score-follow';
import type { PassageSelection } from '../app/usePassageSelection';
import { PassageBar } from './PassageBar';
import { t as practiceText } from '../i18n/catalogs/practice-ui';

const SCORE_CURSOR_OPTIONS = [{ type: CursorType.ThinLeft, color: '#bd4d35', alpha: 0.85, follow: false }];
const INVALID_XML = 'The MusicXML file is not valid XML.';

function labelScorePages(container: HTMLElement) {
  for (const page of container.querySelectorAll<HTMLElement>(':scope > [data-score-page]')) {
    page.setAttribute('aria-label', t('Score page {page}', { page: page.dataset.scorePage! }));
  }
}

export type ScoreViewProps = {
  xml: string;
  position: number;
  measures?: readonly CanonicalMeasure[];
  playing: boolean;
  followMode?: FollowMode;
  followEnabled?: boolean;
  noteLocation?: { focusScore: boolean } | null;
  onSeek: (beat: number) => void;
  /** Passage selection owned by the app: while it is on, a tap on a measure picks it instead of seeking. */
  passage?: PassageSelection;
};

type Box = {
  key: string;
  left: number;
  top: number;
  width: number;
  height: number;
  kind: 'loop' | 'pending';
  first: boolean;
  last: boolean;
  label: string;
};

export default function ScoreView({
  xml,
  position,
  measures,
  playing,
  followMode = 'scroll',
  followEnabled = true,
  noteLocation = null,
  onSeek,
  passage,
}: ScoreViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const osmdRef = useRef<OpenSheetMusicDisplay | null>(null);
  const [loading, setLoading] = useState(false);
  const [renderRevision, setRenderRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [openOctaves, setOpenOctaves] = useState(0);
  const locale = useLocale();
  const generationRef = useRef(0);
  const isMountedRef = useRef(true);
  const followState = useRef(freshFollowState());
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(1);
  const [layoutTick, setLayoutTick] = useState(0);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const viewRef = useRef<HTMLDivElement>(null);
  const shownLocation = useRef<typeof noteLocation>(null);
  const latest = useRef({ position, measures, playing, followMode, followEnabled, noteLocation });
  latest.current = { position, measures, playing, followMode, followEnabled, noteLocation };
  const positionCursor = useCallback(() => {
    const osmd = osmdRef.current;
    const container = containerRef.current;
    if (!osmd || !container || !osmd.IsReadyToRender() || !osmd.cursor) return;
    const current = latest.current;
    const cursor = syncSourceCursor(osmd, current.position, current.measures);
    container.dataset.sourceBeat = String(cursor.sourceBeat);
    container.dataset.sourceMeasure = String(cursor.measure);
    container.dataset.engravingBeat = String(cursor.engravingBeat);
    container.dataset.sourcePage = String(currentScorePage(osmd));
    const location = current.noteLocation;
    const reveal = !!location && location !== shownLocation.current;
    const followed = followScorePosition(osmd, container, followState.current, {
      mode: current.followMode,
      enabled: current.followEnabled,
      playing: current.playing,
      beat: current.position,
      reveal,
    });
    if (current.followMode === 'page' && followed) setPageNumber(currentScorePage(osmd));
    shownLocation.current = location;
    if (reveal && location.focusScore) container.closest('main')?.focus({ preventScroll: true });
  }, []);

  // Keep track of mounted state
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (osmdRef.current) {
        try {
          osmdRef.current.destroy();
        } catch {
          // ignore cleanup errors on unmount
        }
        osmdRef.current = null;
      }
    };
  }, []);

  // Main load and render effect
  useEffect(() => {
    if (!xml.trim()) {
      if (osmdRef.current) {
        try {
          osmdRef.current.clear();
        } catch {
          // ignore
        }
      }
      setLoading(false);
      setError(null);
      return;
    }

    const currentGeneration = ++generationRef.current;
    if (containerRef.current) {
      delete containerRef.current.dataset.sourceBeat;
      delete containerRef.current.dataset.sourceMeasure;
      delete containerRef.current.dataset.engravingBeat;
    }
    setLoading(true);
    setError(null);
    setOpenOctaves(0);

    const initAndRender = async () => {
      const container = containerRef.current;
      if (!container) return;

      try {
        let osmd = osmdRef.current;
        if (!osmd) {
          osmd = new OpenSheetMusicDisplay(container, {
            autoResize: false, // We control resizing via ResizeObserver
            backend: 'svg',
            drawTitle: false, // Title and composer are already rendered in App header
            drawSubtitle: false,
            drawComposer: false,
            drawLyricist: false,
            drawPartNames: true,
            drawMetronomeMarks: true,
            followCursor: false,
            cursorsOptions: SCORE_CURSOR_OPTIONS,
          });
          osmdRef.current = osmd;
        }

        // Playback owns repeat expansion. The notation cursor traverses source order only.
        osmd.setPageFormat(followMode === 'page' ? 'A4_P' : 'Endless');
        followState.current = freshFollowState();
        osmd.EngravingRules.CursorIgnoreRepetitions = true;
        // User input is XML, never a URL for OSMD to fetch.
        const document = new DOMParser().parseFromString(xml, 'application/xml');
        if (document.getElementsByTagName('parsererror').length) throw new Error(INVALID_XML);
        await osmd.load(document);

        // Check if obsolete
        if (generationRef.current !== currentGeneration || !isMountedRef.current) {
          return;
        }

        setOpenOctaves(countOpenOctaveShifts(osmd.Sheet));
        osmd.render();
        const pages = arrangeScorePages(container, followMode);
        setPageCount(pages.length || 1);
        setPageNumber(1);

        if (osmd.cursor) {
          osmd.cursor.show();
          osmd.cursor.reset();
          alignCursorToSvg(osmd);
        }

        if (isMountedRef.current && generationRef.current === currentGeneration) {
          setLoading(false);
          setRenderRevision((revision) => revision + 1);
          setError(null);
        }
      } catch (err) {
        if (isMountedRef.current && generationRef.current === currentGeneration) {
          setLoading(false);
          const msg = err instanceof Error ? err.message : String(err);
          setError(msg);
        }
      }
    };

    void initAndRender();
  }, [xml, followMode]);

  // Update the OSMD page labels without rebuilding the notation or resetting the cursor.
  useEffect(() => {
    if (containerRef.current) labelScorePages(containerRef.current);
  }, [locale, renderRevision]);

  // Browser printing is synchronous. Paginate the already loaded score, rather
  // than printing the screen's endless SVG or just the visible horizontal page.
  useEffect(() => {
    let restore: (() => void) | undefined;
    const before = () => {
      const osmd = osmdRef.current;
      const host = containerRef.current;
      if (restore || !host || !osmd?.IsReadyToRender()) return;
      const { followMode: mode } = latest.current;
      const left = host.scrollLeft;
      const pagesBefore = host.querySelectorAll('[data-score-page]');
      if (!pagesBefore.length) return;
      // Switching page formats only changes engraving, not playback or saved preferences.
      if (mode === 'scroll') {
        osmd.setPageFormat('A4_P');
        osmd.render();
      }
      const pages = arrangeScorePages(host, 'page');
      for (const page of pages) {
        const svg = page.querySelector('svg');
        if (svg && !svg.hasAttribute('viewBox')) {
          const w = svg.width.baseVal.value;
          const h = svg.height.baseVal.value;
          if (w > 0 && h > 0) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        }
      }
      restore = () => {
        if (mode === 'scroll') {
          osmd.setPageFormat('Endless');
          osmd.render();
          arrangeScorePages(host, mode);
          if (osmd.cursor) positionCursor();
        }
        labelScorePages(host);
        host.scrollLeft = left;
      };
    };
    const after = () => {
      restore?.();
      restore = undefined;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, [positionCursor]);

  // Position / cursor synchronization without reloading
  useEffect(() => {
    const osmd = osmdRef.current;
    if (loading || !osmd || !osmd.IsReadyToRender() || !osmd.cursor) return;

    const frame = requestAnimationFrame(() => {
      try {
        positionCursor();
      } catch {
        if (containerRef.current) {
          delete containerRef.current.dataset.sourceBeat;
          delete containerRef.current.dataset.sourceMeasure;
          delete containerRef.current.dataset.engravingBeat;
        }
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [position, measures, playing, followEnabled, followMode, noteLocation, loading, renderRevision, positionCursor]);

  // ResizeObserver for clean responsive rerenders
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let resizeTimer: number | null = null;
    let lastWidth = container.clientWidth;
    const observer = new ResizeObserver(() => {
      const width = container.clientWidth;
      if (Math.abs(width - lastWidth) < 1) return;
      lastWidth = width;
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        const osmd = osmdRef.current;
        if (osmd && osmd.IsReadyToRender() && isMountedRef.current) {
          try {
            osmd.render();
            const pages = arrangeScorePages(container, latest.current.followMode);
            labelScorePages(container);
            setPageCount(pages.length || 1);
            if (osmd.cursor) positionCursor();
            setLayoutTick((tick) => tick + 1);
          } catch {
            // Ignore transient resize errors
          }
        }
      }, 250);
    });

    observer.observe(container);

    return () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      observer.disconnect();
    };
  }, [positionCursor]);

  /** Index of the graphical measure under a client point, using the same bounds the tap-to-seek feature uses. */
  const measureAtPoint = useCallback((e: MouseEvent<HTMLDivElement>): number => {
    const osmd = osmdRef.current;
    if (!osmd || !osmd.GraphicSheet || !osmd.IsReadyToRender()) return -1;
    const svg = (e.target as Element).closest('svg');
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return -1;
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
    const clickedPage = svg.closest<HTMLElement>('[data-score-page]')?.dataset.scorePage;
    try {
      const measureList = osmd.GraphicSheet.MeasureList;
      if (!measureList || !measureList.length) return -1;
      const zoom = osmd.zoom || 1;
      // Prefer the engraved element under the pointer: OSMD names each drawn measure and staff osmd-m<measure>-<staff>.
      const drawn = /^osmd-m(\d+)-\d+$/.exec((e.target as Element).closest('g.vf-measure')?.id ?? '');
      if (drawn && Number(drawn[1]) < measureList.length) return Number(drawn[1]);
      // Blank staff or the gap between the two staves of a piano part: use the boxes of the staves themselves.
      // Neighbouring systems overlap, so a system's own box must not decide this. One staff is about 40 units tall
      // even where OSMD reports a shorter box (a bar holding one whole note).
      let best = -1;
      let nearest = Infinity;
      for (let m = 0; m < measureList.length; m++) {
        const staves = (measureList[m] ?? []).filter((gm) => {
          if (!gm?.PositionAndShape || !gm.parentSourceMeasure) return false;
          const graphicalPage = gm.ParentMusicSystem?.Parent;
          return !(clickedPage && graphicalPage && graphicalPage.PageNumber !== Number(clickedPage));
        });
        const systems = new Map<unknown, typeof staves>();
        for (const gm of staves) systems.set(gm.ParentMusicSystem, [...(systems.get(gm.ParentMusicSystem) ?? []), gm]);
        for (const group of systems.values()) {
          let left = Infinity;
          let top = Infinity;
          let right = -Infinity;
          let bottom = -Infinity;
          for (const gm of group) {
            const box = gm.PositionAndShape;
            // OSMD units are about 10 px at zoom 1.
            left = Math.min(left, box.AbsolutePosition.x * 10 * zoom);
            right = Math.max(right, (box.AbsolutePosition.x + box.Size.width) * 10 * zoom);
            top = Math.min(top, box.AbsolutePosition.y * 10 * zoom);
            bottom = Math.max(bottom, (box.AbsolutePosition.y + Math.max(box.Size.height, 4)) * 10 * zoom);
          }
          if (point.x < left || point.x > right) continue;
          const distance = point.y < top ? top - point.y : point.y > bottom ? point.y - bottom : 0;
          if (distance < nearest) {
            nearest = distance;
            best = m;
          }
        }
      }
      if (nearest <= 0) return best;
    } catch {
      // A click that matches no known bounding box does nothing.
    }
    return -1;
  }, []);

  // A tap seeks, or while the user is choosing a passage, picks that measure. Nothing else reacts to taps.
  const handleClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const selecting = !!passage?.selecting;
      const m = measureAtPoint(e);
      if (m < 0) return;
      if (selecting) {
        passage?.pick(m + 1);
        return;
      }
      const osmd = osmdRef.current;
      const sourceMeasure = osmd?.GraphicSheet.MeasureList[m]?.find(
        (gm) => gm?.parentSourceMeasure,
      )?.parentSourceMeasure;
      const beat = measures?.[m]?.startBeat ?? (sourceMeasure ? sourceMeasure.AbsoluteTimestamp.RealValue * 4 : null);
      if (beat !== null) onSeek(beat);
    },
    [onSeek, measures, passage, measureAtPoint],
  );

  const highlights = passage?.highlights;
  // Draw the chosen and pending measures over the notation without touching OSMD's own SVG.
  useLayoutEffect(() => {
    const osmd = osmdRef.current;
    const container = containerRef.current;
    const view = viewRef.current;
    if (!highlights?.length || loading || !osmd || !container || !view || !osmd.IsReadyToRender()) {
      setBoxes((previous) => (previous.length ? [] : previous));
      return;
    }
    const zoom = osmd.zoom || 1;
    const origin = view.getBoundingClientRect();
    const next: Box[] = [];
    try {
      const list = osmd.GraphicSheet.MeasureList;
      for (const item of highlights) {
        for (let number = item.start; number <= item.end; number++) {
          const staves = list?.[number - 1] ?? [];
          const byPage = new Map<number, { x1: number; y1: number; x2: number; y2: number }>();
          for (const gm of staves) {
            if (!gm?.PositionAndShape) continue;
            const page = gm.ParentMusicSystem?.Parent?.PageNumber ?? 1;
            const b = gm.PositionAndShape;
            const line = gm.ParentMusicSystem?.PositionAndShape ?? b;
            const x1 = b.AbsolutePosition.x * 10 * zoom;
            const y1 = Math.min(line.AbsolutePosition.y, b.AbsolutePosition.y) * 10 * zoom;
            const x2 = x1 + b.Size.width * 10 * zoom;
            const y2 =
              Math.max(line.AbsolutePosition.y + line.Size.height, b.AbsolutePosition.y + b.Size.height) * 10 * zoom;
            const union = byPage.get(page);
            if (union) {
              union.x1 = Math.min(union.x1, x1);
              union.y1 = Math.min(union.y1, y1);
              union.x2 = Math.max(union.x2, x2);
              union.y2 = Math.max(union.y2, y2);
            } else byPage.set(page, { x1, y1, x2, y2 });
          }
          for (const [page, u] of byPage) {
            const svg =
              container.querySelector<SVGSVGElement>(`[data-score-page="${page}"] svg`) ??
              container.querySelector<SVGSVGElement>('svg');
            const matrix = svg?.getScreenCTM();
            if (!svg || !matrix) continue;
            const a = new DOMPoint(u.x1, u.y1).matrixTransform(matrix);
            const b = new DOMPoint(u.x2, u.y2).matrixTransform(matrix);
            next.push({
              key: `${item.kind}-${number}-${page}`,
              left: a.x - origin.left,
              top: a.y - origin.top,
              width: b.x - a.x,
              height: b.y - a.y,
              kind: item.kind,
              first: number === item.start,
              last: number === item.end,
              label: item.kind === 'pending' ? practiceText('Start') : practiceText('Loop'),
            });
          }
        }
      }
    } catch {
      // Highlights are a visual aid. The status text still says which measures are chosen.
    }
    setBoxes(next);
  }, [highlights, loading, renderRevision, layoutTick, pageNumber, locale]);

  return (
    <div className="score-view" ref={viewRef} style={{ background: '#fffdf8' }}>
      {passage && measures?.length ? <PassageBar passage={passage} /> : null}
      {loading && (
        <div className="score-render-message" role="status">
          {t('Laying out the score…')}
        </div>
      )}
      {openOctaves > 0 && (
        <div className="notice" role="status" aria-label={t('Score layout warnings')}>
          <p>
            {t(
              'Octave shifts without an end marker: {count}. The lines extend to the end of the score, but playback uses the pitches in the file. Check the original score.',
              { count: openOctaves },
            )}
          </p>
        </div>
      )}
      {error && (
        <div className="score-render-error" role="alert">
          {t('Could not render the score: {detail}', { detail: error === INVALID_XML ? t(INVALID_XML) : error })}
        </div>
      )}
      {followMode === 'page' && !error && (
        <nav
          aria-label={t('Score page navigation')}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 18,
            padding: '10px 0',
            color: '#6b736d',
          }}
        >
          <button
            type="button"
            aria-label={t('Previous score page')}
            disabled={pageNumber <= 1}
            onClick={() => {
              const page = Math.max(1, pageNumber - 1);
              if (containerRef.current) showScorePage(containerRef.current, page);
              setPageNumber(page);
            }}
          >
            {t('← Previous page')}
          </button>
          <span aria-live="polite">{t('Page {current} of {total}', { current: pageNumber, total: pageCount })}</span>
          <button
            type="button"
            aria-label={t('Next score page')}
            disabled={pageNumber >= pageCount}
            onClick={() => {
              const page = Math.min(pageCount, pageNumber + 1);
              if (containerRef.current) showScorePage(containerRef.current, page);
              setPageNumber(page);
            }}
          >
            {t('Next page →')}
          </button>
        </nav>
      )}
      <div
        ref={containerRef}
        className={`score-render-host ${passage?.selecting ? 'is-selecting' : ''}`}
        aria-label={followMode === 'page' ? t('Horizontal score pages') : t('Continuous scrolling score')}
        onScroll={(e) => {
          if (followMode !== 'page') return;
          if (highlights?.length) setLayoutTick((tick) => tick + 1);
          const container = e.currentTarget;
          const pages = Array.from(container.children).filter(
            (element) => element instanceof HTMLElement && element.dataset.scorePage,
          ) as HTMLElement[];
          const left = container.getBoundingClientRect().left;
          const nearest = pages.reduce<HTMLElement | null>(
            (best, page) =>
              !best ||
              Math.abs(page.getBoundingClientRect().left - left) < Math.abs(best.getBoundingClientRect().left - left)
                ? page
                : best,
            null,
          );
          if (nearest) setPageNumber(Number(nearest.dataset.scorePage));
        }}
        onClick={handleClick}
        style={{
          display: error ? 'none' : followMode === 'page' ? 'flex' : 'block',
          cursor: 'pointer',
          minHeight: followMode === 'page' ? 0 : '320px',
          maxWidth: '100%',
        }}
      />
      {boxes.length > 0 && (
        <div className="passage-overlay" aria-hidden="true">
          {boxes.map((box) => (
            <span
              key={box.key}
              className={`passage-box ${box.kind} ${box.first ? 'is-first' : ''} ${box.last ? 'is-last' : ''}`}
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            >
              {box.first && <b>{box.label}</b>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
