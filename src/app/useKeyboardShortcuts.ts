import { useEffect } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { Score } from '../music';

type Options = {
  togglePlay: () => Promise<void>;
  score: Score | null;
  currentMeasureIndex: number;
  seek: (beat: number) => void;
  /** Leave key handling to the shortcuts dialog or mobile tools when open. */
  showKeys: boolean;
  compactLayout: boolean;
  mobileToolsOpen: boolean;
  setMetronome: Dispatch<SetStateAction<boolean>>;
  setLoop: Dispatch<SetStateAction<boolean>>;
  openShortcuts: () => void;
};

/**
 * Global practice shortcuts leave focused controls alone. Holding Space must not
 * start and pause playback repeatedly.
 */
export function useKeyboardShortcuts({
  togglePlay,
  score,
  currentMeasureIndex,
  seek,
  showKeys,
  compactLayout,
  mobileToolsOpen,
  setMetronome,
  setLoop,
  openShortcuts,
}: Options) {
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      const target = e.target;
      if (
        e.defaultPrevented ||
        e.isComposing ||
        showKeys ||
        (compactLayout && mobileToolsOpen) ||
        (target instanceof HTMLElement && target.isContentEditable) ||
        (target instanceof Element &&
          target.closest('input, select, textarea, button, summary, a[href], [role="button"]')) ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      ) {
        return;
      }
      if (!score) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) void togglePlay();
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const index = Math.max(
          0,
          Math.min(score.measures.length - 1, currentMeasureIndex + (e.key === 'ArrowRight' ? 1 : -1)),
        );
        seek(score.measures[index].startBeat);
      }
      if (e.key === 'Home') {
        e.preventDefault();
        seek(0);
      }
      // Navigation may repeat; switches should change only once per key press.
      if (e.repeat) return;
      if (e.key.toLowerCase() === 'm') setMetronome((v) => !v);
      if (e.key.toLowerCase() === 'l') setLoop((v) => !v);
      if (e.key === '?') openShortcuts();
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, [
    togglePlay,
    score,
    currentMeasureIndex,
    seek,
    showKeys,
    compactLayout,
    mobileToolsOpen,
    setMetronome,
    setLoop,
    openShortcuts,
  ]);
}
