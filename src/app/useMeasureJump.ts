import { useEffect, useRef, useState } from 'react';
import { t } from '../i18n/catalogs/app';
import type { Score } from '../music';

type Options = {
  score: Score | null;
  currentMeasureIndex: number;
  seek: (beat: number) => void;
};

/** Follow playback unless the user is editing the measure number. */
export function useMeasureJump({ score, currentMeasureIndex, seek }: Options) {
  const [jumpMeasure, setJumpMeasure] = useState('1');
  const [invalid, setInvalid] = useState(false);
  const jumpError =
    invalid && score ? t('Enter a whole measure number from 1 to {max}.', { max: score.measures.length }) : '';
  const jumpFocused = useRef(false);

  useEffect(() => {
    if (!jumpFocused.current) {
      setJumpMeasure(String(currentMeasureIndex + 1));
      setInvalid(false);
    }
  }, [currentMeasureIndex, score]);

  function jumpToMeasure() {
    if (!score) return;
    const number = Number(jumpMeasure);
    if (!jumpMeasure.trim() || !Number.isInteger(number) || number < 1 || number > score.measures.length) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    seek(score.measures[number - 1].startBeat);
  }

  /** Display the measure at the restored playback position. */
  function resetForScore(next: Score, position: number) {
    setJumpMeasure(String(Math.max(1, next.measures.findLastIndex((measure) => measure.startBeat <= position) + 1)));
    setInvalid(false);
  }

  function changeJumpMeasure(value: string) {
    setJumpMeasure(value);
    setInvalid(false);
  }

  return { jumpMeasure, jumpError, jumpFocused, jumpToMeasure, resetForScore, changeJumpMeasure };
}

export type MeasureJump = ReturnType<typeof useMeasureJump>;
