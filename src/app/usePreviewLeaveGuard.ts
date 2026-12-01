import { useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Score } from '../music';
import type { LibrarySaveState } from '../practice/library';
import type { ActiveDocument } from './types';

type Options = {
  activeRef: RefObject<ActiveDocument | null>;
  scoreRef: RefObject<Score | null>;
  libraryStates: RefObject<Map<string, LibrarySaveState>>;
  /** The XML each preview opened with. */
  previewBases: RefObject<Map<string, string>>;
};

/**
 * A protected preview cannot save, so its edits exist only in this tab. Leaving it (opening another
 * score, or reopening the same one) would drop them. Ask first, but only when the score's XML differs
 * from both the saved copy and the last MusicXML backup the user downloaded. Practice settings
 * such as tempo do not change the XML, so they never ask.
 */
export function usePreviewLeaveGuard({ activeRef, scoreRef, libraryStates, previewBases }: Options) {
  const [asking, setAsking] = useState(false);
  const answer = useRef<((leave: boolean) => void) | null>(null);
  const backedUpXml = useRef<string | null>(null);
  // Permission belongs to this open operation and this exact edited score instance.
  const discardedScore = useRef<Score | null>(null);

  function atRisk() {
    const id = activeRef.current?.id;
    const xml = scoreRef.current?.xml;
    if (!id || xml === undefined || libraryStates.current.get(id)?.status !== 'preview') return false;
    return xml !== previewBases.current.get(id) && xml !== backedUpXml.current;
  }

  /** Whether an open that finishes now may replace the score: nothing unbacked, or the user already agreed. */
  function canReplace() {
    return !atRisk() || scoreRef.current === discardedScore.current;
  }

  /** Resolves true to go on, false to stay on the current score. */
  function confirmLeave(): Promise<boolean> {
    discardedScore.current = null;
    if (!atRisk()) return Promise.resolve(true);
    answer.current?.(false);
    return new Promise((resolve) => {
      answer.current = resolve;
      setAsking(true);
    });
  }

  function settle(leave: boolean) {
    if (leave) discardedScore.current = scoreRef.current;
    const resolve = answer.current;
    answer.current = null;
    setAsking(false);
    resolve?.(leave);
  }

  return {
    asking,
    atRisk,
    canReplace,
    confirmLeave,
    /** Remember the XML of the downloaded backup. Editing again makes the preview at risk again. */
    noteBackup: (xml: string) => {
      backedUpXml.current = xml;
    },
    stay: () => settle(false),
    leave: () => settle(true),
  };
}
