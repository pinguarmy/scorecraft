import { t } from '../i18n/catalogs/app';
import { useLocale } from '../i18n/react';
import { useMemo, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { Score, ScorePlayer } from '../music';
import { DEFAULT_INSTRUMENT, getInstrumentWarnings, isInstrumentId } from '../music/instruments';
import type { InstrumentId } from '../music/instruments';
import { ARRANGEMENTS, allPartsInstrumentMap, getArrangementMap } from '../music/arrangements';
import type { ArrangementPreset } from '../music/arrangements';
import type { PracticeSession } from '../practice/session';
import { instrumentMap } from './score-helpers';
import type { SetNotice } from './types';

type Options = {
  score: Score | null;
  partInstruments: Record<string, InstrumentId>;
  setPartInstruments: Dispatch<SetStateAction<Record<string, InstrumentId>>>;
  player: RefObject<ScorePlayer | null>;
  sessionRef: RefObject<PracticeSession | null>;
  saveCurrent: () => void;
  setNotice: SetNotice;
};

/**
 * Sound controls: apply an arrangement preset, set one instrument for all parts, or change individual parts.
 * Apply the mapping to the player and save it to the session without changing position or other practice settings.
 */
export function useInstrumentArrangement({
  score,
  partInstruments,
  setPartInstruments,
  player,
  sessionRef,
  saveCurrent,
  setNotice,
}: Options) {
  const [arrangementPreset, setArrangementPreset] = useState('none');
  const [showInstrumentDetails, setShowInstrumentDetails] = useState(false);
  const locale = useLocale();

  const instrumentWarnings = useMemo(
    () => (score ? getInstrumentWarnings(score, partInstruments, locale) : []),
    [score, partInstruments, locale],
  );

  function applyInstrumentMap(map: Record<string, InstrumentId>, message: string) {
    if (!score) return;
    const next = instrumentMap(map, score);
    const changed = score.parts.some(
      (part) => (partInstruments[part.id] ?? DEFAULT_INSTRUMENT) !== (next[part.id] ?? DEFAULT_INSTRUMENT),
    );
    if (!changed) return;
    player.current?.setPartInstruments(next);
    setPartInstruments(next);
    if (sessionRef.current) {
      sessionRef.current = { ...sessionRef.current, partInstruments: { ...next } };
      saveCurrent();
    }
    setNotice({ kind: 'info', text: message });
  }

  function applyArrangement(value: string) {
    if (!score) return;
    if (value === 'none') {
      setArrangementPreset('none');
      return;
    }
    if (!ARRANGEMENTS.some((item) => item.id === value)) return;
    try {
      const next = getArrangementMap(score, value as ArrangementPreset);
      applyInstrumentMap(
        next,
        t(
          'Arrangement updated for the full score. Press Play to continue with the same tempo, position, solo, mute and loop settings.',
        ),
      );
      setArrangementPreset(value);
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Could not update the arrangement: {error}', { error: e instanceof Error ? e.message : String(e) }),
      });
    }
  }

  function applyAllInstruments(value: string) {
    if (!score || !isInstrumentId(value)) return;
    try {
      const next = allPartsInstrumentMap(score, value);
      applyInstrumentMap(
        next,
        t('Updated the instruments for all parts. Press Play to continue with your other practice settings.'),
      );
      setArrangementPreset('none');
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Could not update the arrangement: {error}', { error: e instanceof Error ? e.message : String(e) }),
      });
    }
  }

  function changePartInstrument(partId: string, value: string) {
    if (!score || !isInstrumentId(value)) return;
    const part = score.parts.find((item) => item.id === partId);
    if (!part || (value === 'drums' && !part.notes.some((note) => note.percussion !== undefined))) return;
    if ((partInstruments[partId] ?? DEFAULT_INSTRUMENT) === value) return;
    setArrangementPreset('none');
    applyInstrumentMap(
      { ...partInstruments, [partId]: value },
      t(
        'Instrument changed. Press Play to continue from the same position. Your score corrections and settings for other parts are unchanged.',
      ),
    );
  }

  /** Opening another score restores the current arrangement and collapses the per-part controls. */
  function reset() {
    setArrangementPreset('none');
    setShowInstrumentDetails(false);
  }

  return {
    arrangementPreset,
    showInstrumentDetails,
    setShowInstrumentDetails,
    instrumentWarnings,
    applyArrangement,
    applyAllInstruments,
    changePartInstrument,
    reset,
  };
}

export type InstrumentArrangement = ReturnType<typeof useInstrumentArrangement>;
