import type { Score, ScoreMeasure } from './types';

/** Quarter-note BPM limits for score parsing, playback and practice controls. */
export const TEMPO_MIN = 20;
export const TEMPO_MAX = 400;

/** Common compound meters group eighth notes in threes. Never infer a meter from a bar's length. */
export function pulseQuarterBeats(meter: ScoreMeasure['meter']): number {
  return meter?.denominator === 8 && (meter.numerator === 6 || meter.numerator === 9 || meter.numerator === 12)
    ? 1.5
    : 1;
}

export function clampTempo(bpm: number): number {
  return Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, bpm));
}

/** Normalize written marks before scaling so an out-of-range opening mark still matches the practice control. */
export function effectiveTempo(written: number, base: number, practice: number): number {
  return clampTempo((clampTempo(written) / base) * practice);
}

/** Build a clock for the supplied timeline (source, repeat-expanded, or excerpt). */
export function createTempoClock(score: Pick<Score, 'tempo' | 'measures'>, practiceTempo?: number) {
  // Keep the export default for callers with an invalid, manually constructed Score.
  const scoreTempo = Number.isFinite(score.tempo) && score.tempo > 0 ? score.tempo : 120;
  const practice =
    practiceTempo !== undefined && Number.isFinite(practiceTempo) && practiceTempo > 0 ? practiceTempo : scoreTempo;
  const initial = score.measures[0];
  const base = clampTempo(scoreTempo);
  const changes = [
    { beat: 0, bpm: effectiveTempo(initial?.startBeat === 0 ? (initial.tempo ?? base) : base, base, practice) },
  ];
  const startSeconds = [0];
  for (const { startBeat, tempo } of score.measures) {
    if (tempo === undefined || startBeat <= 0) continue;
    const previous = changes[changes.length - 1];
    const bpm = effectiveTempo(tempo, base, practice);
    if (bpm === previous.bpm) continue;
    startSeconds.push(startSeconds[startSeconds.length - 1] + ((startBeat - previous.beat) * 60) / previous.bpm);
    changes.push({ beat: startBeat, bpm });
  }

  // Before zero and after the last breakpoint, the first and last intervals extend indefinitely.
  function intervalAt(value: number, axis: 'beat' | 'second'): number {
    let low = 0;
    let high = changes.length;
    while (low + 1 < high) {
      const middle = Math.floor((low + high) / 2);
      const start = axis === 'beat' ? changes[middle].beat : startSeconds[middle];
      if (start <= value) low = middle;
      else high = middle;
    }
    return low;
  }

  return {
    changes,
    beatToSeconds(beat: number): number {
      const index = intervalAt(beat, 'beat');
      return startSeconds[index] + ((beat - changes[index].beat) * 60) / changes[index].bpm;
    },
    secondsToBeat(seconds: number): number {
      const index = intervalAt(seconds, 'second');
      return changes[index].beat + ((seconds - startSeconds[index]) * changes[index].bpm) / 60;
    },
    bpmAt(beat: number): number {
      return changes[intervalAt(beat, 'beat')].bpm;
    },
  };
}
