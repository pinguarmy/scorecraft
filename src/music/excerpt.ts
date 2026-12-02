import { t } from '../i18n/catalogs/music';
import type { Score, ScoreMeasure } from './types';

function measureLookup(measures: ScoreMeasure[]): (beat: number) => number {
  const ends = measures.map(({ startBeat, duration }) => startBeat + duration);
  const ordered = ends.every(
    (end, i) =>
      Number.isFinite(end) && (i === 0 || (end >= ends[i - 1] && measures[i].startBeat >= measures[i - 1].startBeat)),
  );
  if (!ordered) {
    // Keep first-match behavior when range validation accepts unusual bounds.
    return (beat) => measures.find((item, i) => beat >= item.startBeat && beat < ends[i])?.number ?? 1;
  }
  return (beat) => {
    // Search ends, not starts, so a rounding overlap still belongs to the first measure.
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (ends[mid] <= beat) low = mid + 1;
      else high = mid;
    }
    const measure = measures[low];
    return measure && beat >= measure.startBeat ? measure.number : 1;
  };
}

/** Performance-only copy. XML deliberately remains the complete source notation. */
export function excerptScore(score: Score, range: { start: number; end: number }): Score {
  const { start, end } = range ?? {};
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > score.measures.length) {
    throw new Error(
      t('Invalid measure range. Choose whole measure numbers within the score, with the start no later than the end.'),
    );
  }
  const selected = score.measures.slice(start - 1, end);
  const from = selected[0].startBeat;
  const to = selected.at(-1)!.startBeat + selected.at(-1)!.duration;
  if (
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    to <= from ||
    selected.some(
      (measure, index) =>
        !Number.isFinite(measure.duration) ||
        measure.duration <= 0 ||
        (index > 0 &&
          Math.abs(measure.startBeat - selected[index - 1].startBeat - selected[index - 1].duration) > 1e-6),
    )
  ) {
    throw new Error(t('Cannot export this excerpt: the selected measures have gaps or invalid durations.'));
  }
  const measures = selected.map((measure, index) => ({
    ...measure,
    number: index + 1,
    startBeat: measure.startBeat - from,
  }));
  const measureAtBeat = measureLookup(measures);
  const parts = score.parts.map((part) => ({
    ...part,
    notes: part.notes.flatMap((note) => {
      const clippedStart = Math.max(from, note.beat);
      const clippedEnd = Math.min(to, note.beat + note.duration);
      if (!(clippedEnd > clippedStart) || !Number.isFinite(clippedStart) || !Number.isFinite(clippedEnd)) return [];
      const beat = clippedStart - from;
      return [{ ...note, beat, duration: clippedEnd - clippedStart, measure: measureAtBeat(beat) }];
    }),
  }));
  return { ...score, parts, measures, totalBeats: to - from, playback: undefined, warnings: [...score.warnings] };
}
