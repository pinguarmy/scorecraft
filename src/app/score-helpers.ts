// Score helpers for pitch names, instrument mappings, session limits and practice summaries.
// These helpers do not require a browser and can run in Node tests.
import { t } from '../i18n/catalogs/app';
import type { Score, ScoreNote } from '../music/types';
import { isInstrumentId } from '../music/instruments';
import type { InstrumentId } from '../music/instruments';
import { clampTempo } from '../music/tempo';

const pitchNames = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/** Convert MIDI pitches to note names, for example 60 to C4 and 61 to C♯4. */
export const pitchName = (midi: number) => `${pitchNames[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

/** Label an existing pitched note, without guessing a spelling when the source has none. */
export const writtenNoteName = (note: Pick<ScoreNote, 'writtenPitch' | 'midi'>) =>
  note.writtenPitch ?? `MIDI ${note.midi}`;

/**
 * Keep only existing parts mapped to known instruments.
 * Only parts with percussion notes can use the drum kit.
 */
export function instrumentMap(value: Record<string, string> | undefined, score: Score): Record<string, InstrumentId> {
  const result: Record<string, InstrumentId> = {};
  for (const part of score.parts) {
    const id = value?.[part.id];
    if (isInstrumentId(id) && (id !== 'drums' || part.notes.some((note) => note.percussion !== undefined))) {
      result[part.id] = id;
    }
  }
  return result;
}

/** Score limits used by sanitizeSession. */
export function scoreBounds(score: Score) {
  return {
    tempo: score.tempo,
    totalBeats: score.totalBeats,
    measureCount: score.measures.length,
    partIds: score.parts.map((part) => part.id),
  };
}

/** Return the zero-based measure index at the playback position, or 0 without a score. */
export function measureIndexAt(score: Score | null, position: number) {
  return score
    ? Math.max(
        0,
        score.measures.findLastIndex((m) => m.startBeat <= position + 0.001),
      )
    : 0;
}

/** When a part is soloed, the player mutes every other part. */
export function effectiveMutedParts(score: Score, solo: string | null, muted: string[]) {
  return solo ? score.parts.filter((p) => p.id !== solo).map((p) => p.id) : muted;
}

/** Return the parsed base tempo and its playable whole-BPM presets. */
export function tempoPresets(score: Score | null) {
  const baseTempo = score && Number.isFinite(score.tempo) && score.tempo > 0 ? score.tempo : 100;
  return {
    baseTempo,
    slowTempo: clampTempo(Math.round(baseTempo * 0.75)),
    fullTempo: clampTempo(Math.round(baseTempo)),
  };
}

export type PracticeSummaryInput = {
  score: Score | null;
  solo: string | null;
  muted: string[];
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  transpose: number;
};

/** Build the one-line practice summary and check whether all parts are muted. */
export function practiceSummary({ score, solo, muted, loop, loopStart, loopEnd, transpose }: PracticeSummaryInput) {
  const soloIndex = score?.parts.findIndex((part) => part.id === solo) ?? -1;
  const effectiveMutedCount = score?.parts.filter((part) => muted.includes(part.id)).length ?? 0;
  const allPartsMuted =
    !!score && soloIndex < 0 && score.parts.length > 0 && effectiveMutedCount === score.parts.length;
  const parts =
    soloIndex >= 0 && score
      ? t('Solo: {part}', { part: score.parts[soloIndex].name })
      : effectiveMutedCount
        ? t('Muted: {count}', { count: effectiveMutedCount })
        : t('All parts');
  const range = loop ? t('Loop measures {start} to {end}', { start: loopStart, end: loopEnd }) : t('Full score');
  const key = transpose
    ? t('Transposition (semitones): {amount}', { amount: `${transpose > 0 ? '+' : ''}${transpose}` })
    : t('Original key');
  return { text: `${parts} · ${range} · ${key}`, allPartsMuted };
}

/** A note that plays through a drum number in the file, so it has no pitch to correct. */
export const isPercussionNote = (note: ScoreNote): note is ScoreNote & { percussion: number } =>
  note.percussion !== undefined;

/** Name a mapped percussion note by its MIDI key, never as a pitch such as C2. */
export const percussionName = (key: number) => t('Percussion key {key}', { key });

/** Label a note in the dropdown with its pitch (or percussion key), part and beat within the measure. */
export function noteLabel(score: Score | null, note: ScoreNote) {
  const part = score?.parts.find((p) => p.id === note.partId);
  const beat = note.beat - (score?.measures[note.measure - 1]?.startBeat || 0) + 1;
  return t('{pitch} · {part} · beat {beat}', {
    pitch: isPercussionNote(note) ? percussionName(note.percussion) : writtenNoteName(note),
    part: part?.name || note.partId,
    beat: Number(beat.toFixed(2)),
  });
}

/** Replace characters that are unsafe in filenames with underscores. */
export const exportFileBase = (title: string) => (title || t('score')).replace(/[\\/:*?"<>|]/g, '_');
