import type { Score, ScoreNote } from '../music/types';

/** A note whose pitch differs from the scan result and that could be matched with confidence. */
export type ScanChange = { note: ScoreNote; scanMidi: number };

export type ScanComparison = {
  /** Pitch differences, in score order. */
  changes: ScanChange[];
  /** Scan result pitch for every confidently matched current note, by current note id. */
  scanPitch: Map<string, number>;
  /** Current notes that were left out because no single scan note lines up with them. */
  unmatched: number;
};

const key = (note: ScoreNote) =>
  [note.partId, Math.round(note.beat * 10000), Math.round(note.duration * 10000), note.percussion ?? ''].join('|');

function group(score: Score) {
  const groups = new Map<string, ScoreNote[]>();
  for (const part of score.parts) {
    for (const note of part.notes) {
      const k = key(note);
      const list = groups.get(k);
      if (list) list.push(note);
      else groups.set(k, [note]);
    }
  }
  return groups;
}

/**
 * Compare the current score with the archived scan result, note by note.
 *
 * Only pitch differences are reported. A note counts as matched when the same part has the same
 * number of notes starting at the same beat with the same length in both scores (chord tones pair
 * up in document order). Anything else is counted as unmatched and never merged or guessed.
 * Time signature changes keep absolute beats, so they do not hide pitch changes.
 */
export function compareWithScan(scan: Score, current: Score): ScanComparison {
  const scanGroups = group(scan);
  const currentGroups = group(current);
  const changes: ScanChange[] = [];
  const scanPitch = new Map<string, number>();
  let unmatched = 0;
  for (const [k, notes] of currentGroups) {
    const source = scanGroups.get(k);
    if (!source || source.length !== notes.length) {
      unmatched += notes.length;
      continue;
    }
    notes.forEach((note, index) => {
      scanPitch.set(note.id, source[index].midi);
      if (source[index].midi !== note.midi) changes.push({ note, scanMidi: source[index].midi });
    });
  }
  const order = new Map<string, number>();
  current.parts.forEach((part) => part.notes.forEach((note) => order.set(note.id, order.size)));
  changes.sort((a, b) => (order.get(a.note.id) ?? 0) - (order.get(b.note.id) ?? 0));
  return { changes, scanPitch, unmatched };
}
