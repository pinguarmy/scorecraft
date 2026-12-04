import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { ScorePlayer } from '../music';
import type { Score } from '../music';
import type { PracticeSession } from '../practice/session';
import type { createLibrarySaver } from '../practice/library';
import type { SetNotice } from './types';
import { t } from '../i18n/catalogs/app';
import { getLocale, type Locale } from '../i18n/runtime';

type Options = {
  /** Suppress saves and count-in cancellation notices while changing scores. */
  switchingRef: RefObject<boolean>;
  sessionRef: RefObject<PracticeSession | null>;
  /** Always points to the latest saveCurrent callback. */
  saveRef: RefObject<() => void>;
  librarySaver: RefObject<ReturnType<typeof createLibrarySaver> | null>;
  /** Abort the active open request on unmount. */
  request: RefObject<AbortController | null>;
  scoreRef: RefObject<Score | null>;
  setNotice: SetNotice;
};

/**
 * Track playback, instrument loading, position and count-in. Refs let callbacks distinguish
 * a pause from cancelling a count-in before the first note. Save every five seconds during
 * playback and flush on pause, page hide or close.
 */
export function usePracticePlayer({
  switchingRef,
  sessionRef,
  saveRef,
  librarySaver,
  request,
  scoreRef,
  setNotice,
}: Options) {
  const [playing, setPlaying] = useState(false);
  const [audioState, setAudioState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [audioDetail, setAudioDetail] = useState<{ locale: Locale; text: string } | null>(null);
  const audioMessage = audioDetail?.locale === getLocale() ? audioDetail.text : '';
  const [position, setPosition] = useState(0);
  const [countInRemaining, setCountInRemaining] = useState<number | null>(null);
  const [countInCancelled, setCountInCancelled] = useState(false);
  const player = useRef<ScorePlayer | null>(null);
  const playingRef = useRef(false);
  const lastPositionSave = useRef(0);
  const countingRef = useRef(false);
  const countEndedRef = useRef(false);
  const inspectingRef = useRef(false);

  useEffect(() => {
    const p = new ScorePlayer({
      onAudioState: (state, message) => {
        setAudioState(state);
        setAudioDetail(message ? { text: message, locale: getLocale() } : null);
      },
      onPosition: (beat, performancePosition) => {
        if (!countingRef.current && playingRef.current) countEndedRef.current = false;
        setPosition(beat);
        if (!switchingRef.current && !inspectingRef.current && sessionRef.current) {
          sessionRef.current.position = beat;
          if (performancePosition === undefined) delete sessionRef.current.performancePosition;
          else sessionRef.current.performancePosition = performancePosition;
          if (!playingRef.current || Date.now() - lastPositionSave.current >= 5000) {
            lastPositionSave.current = Date.now();
            saveRef.current();
          }
        }
      },
      onState: (value) => {
        playingRef.current = value;
        setPlaying(value);
        if (value) setCountInCancelled(false);
        else {
          if (!switchingRef.current && (countingRef.current || countEndedRef.current)) setCountInCancelled(true);
          countingRef.current = false;
          countEndedRef.current = false;
          setCountInRemaining(null);
          if (!switchingRef.current && !inspectingRef.current) {
            saveRef.current();
            void librarySaver.current?.flush();
          }
        }
      },
      onCountIn: (remaining) => {
        if (remaining !== null && Number.isFinite(remaining)) {
          countingRef.current = true;
          countEndedRef.current = false;
          setCountInCancelled(false);
          const displayed = Math.max(0, Math.round(remaining * 1000) / 1000);
          setCountInRemaining((previous) => (previous === displayed ? previous : displayed));
        } else {
          const wasCounting = countingRef.current;
          countingRef.current = false;
          countEndedRef.current = wasCounting;
          setCountInRemaining(null);
          if (wasCounting && !playingRef.current && !switchingRef.current) setCountInCancelled(true);
        }
      },
    });
    player.current = p;
    const save = () => {
      saveRef.current();
      void librarySaver.current?.flush();
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') save();
    };
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      save();
      switchingRef.current = true;
      p.dispose();
      player.current = null;
      request.current?.abort();
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', visibility);
      switchingRef.current = false;
    };
  }, []);

  /** Reset the count-in when switching scores, alongside the player's stop callback. */
  function resetCountIn() {
    countingRef.current = false;
    countEndedRef.current = false;
    setCountInRemaining(null);
    setCountInCancelled(false);
  }

  const seek = useCallback((beat: number) => {
    player.current?.seek(beat);
  }, []);

  /** Move the live playhead for review without replacing the stored practice position. */
  function seekForInspection(beat: number) {
    inspectingRef.current = true;
    try {
      if (playingRef.current) player.current?.pause();
      seek(beat);
    } finally {
      inspectingRef.current = false;
    }
  }

  const togglePlay = useCallback(async () => {
    if (!scoreRef.current) return;
    try {
      if (playing || audioState === 'loading') player.current?.pause();
      else await player.current?.play();
    } catch (e) {
      setNotice({
        kind: 'error',
        text: t('Could not play the score: {message}', { message: e instanceof Error ? e.message : String(e) }),
      });
    }
  }, [playing, audioState]);

  function stopAndRewind() {
    player.current?.stop();
    setPosition(0);
  }

  return {
    player,
    playing,
    setPlaying,
    audioState,
    audioMessage,
    position,
    setPosition,
    countInRemaining,
    countInCancelled,
    resetCountIn,
    seek,
    seekForInspection,
    togglePlay,
    stopAndRewind,
  };
}

export type PracticePlayer = ReturnType<typeof usePracticePlayer>;
