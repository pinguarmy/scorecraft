import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RefObject } from 'react';
import type { Score, ScorePlayer } from '../music';
import type { PracticeSettings } from './usePracticeSettings';

export type PassageHighlight = { start: number; end: number; kind: 'loop' | 'pending' };
type Step = 'off' | 'start' | 'end';

type Options = {
  score: Score | null;
  player: RefObject<ScorePlayer | null>;
  practice: PracticeSettings;
};

/**
 * Pick a practice passage on the notation: one explicit mode, two taps, then a loop.
 * Nothing about the saved range, mutes or tempo changes until the second tap commits,
 * so cancelling or switching scores leaves the earlier practice exactly as it was.
 */
export function usePassageSelection({ score, player, practice }: Options) {
  const [step, setStep] = useState<Step>('off');
  const [anchor, setAnchor] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const measureCount = score?.measures.length ?? 0;
  const { loop, loopStart, loopEnd, setLoop, setLoopStart, setLoopEnd } = practice;

  // A pending selection or open range editor belongs to the score it was started on.
  useEffect(() => {
    setStep('off');
    setAnchor(null);
    setEditing(false);
  }, [score]);

  const cancel = useCallback(() => {
    setStep('off');
    setAnchor(null);
  }, []);

  useEffect(() => {
    if (step === 'off') return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) cancel();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [step, cancel]);

  /** Stop the sound first, so the next tap cannot be mistaken for a seek during playback. */
  function begin() {
    if (!score) return;
    player.current?.pause();
    setAnchor(null);
    setEditing(false);
    setStep('start');
  }

  /** Take a 1-based measure number: the first call sets the start, the second commits the range. */
  function pick(measure: number) {
    if (step === 'off' || !measureCount || !Number.isInteger(measure)) return;
    const picked = Math.min(measureCount, Math.max(1, measure));
    if (step === 'start') {
      setAnchor(picked);
      setStep('end');
      return;
    }
    const first = anchor ?? picked;
    setLoopStart(Math.min(first, picked));
    setLoopEnd(Math.max(first, picked));
    setLoop(true);
    cancel();
  }

  const highlights = useMemo<PassageHighlight[]>(() => {
    const items: PassageHighlight[] = [];
    if (loop && measureCount) items.push({ start: loopStart, end: loopEnd, kind: 'loop' });
    if (step === 'end' && anchor) items.push({ start: anchor, end: anchor, kind: 'pending' });
    return items;
  }, [loop, loopStart, loopEnd, step, anchor, measureCount]);

  /** Typing a measure number is the keyboard way to choose a passage, so a committed number loops it. */
  function setStart(measure: number) {
    setLoopStart(measure);
    setLoopEnd((end) => Math.max(end, measure));
    setLoop(true);
  }
  function setEnd(measure: number) {
    setLoopEnd(measure);
    setLoop(true);
  }

  return {
    score,
    step,
    selecting: step !== 'off',
    anchor,
    begin,
    cancel,
    pick,
    endLoop: () => setLoop(false),
    editing,
    toggleEditing: () => setEditing((value) => !value),
    setStart,
    setEnd,
    measureCount,
    highlights,
    loop,
    loopStart,
    loopEnd,
  };
}

export type PassageSelection = ReturnType<typeof usePassageSelection>;
