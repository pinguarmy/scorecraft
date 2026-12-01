import type { ScoreNote } from './types';

/** Apply practice transposition after the MusicXML instrument interval, at the audio boundary. */
export function playbackMidi(note: ScoreNote, practiceTranspose: number): number {
  const base = note.percussion === undefined ? (note.soundingMidi ?? note.midi) : note.midi;
  return Math.max(0, Math.min(127, Math.round(base + practiceTranspose)));
}
