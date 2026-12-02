export type ScoreNote = {
  id: string;
  partId: string;
  measure: number;
  beat: number;
  duration: number;
  midi: number; // Written pitch used by the note editor (or the mapped drum key).
  writtenPitch?: string; // MusicXML pitch spelling for review, independent of MIDI and playback.
  soundingMidi?: number; // Concert pitch before any practice transpose; absent when it equals the written pitch.
  velocity: number;
  tie?: string;
  percussion?: number;
  legato?: boolean;
};
export type ScorePart = { id: string; name: string; instrument: number; notes: ScoreNote[]; sourcePartId?: string };
export type ScoreMeter = { numerator: number; denominator: number };
export type ScoreKey = { fifths: number; mode: 'major' | 'minor' };
export type ScoreMeasure = {
  number: number;
  startBeat: number;
  duration: number;
  /** Active written meter. Absent if unspecified; null if it cannot be represented as one MIDI signature. */
  meter?: ScoreMeter | null;
  /** Active concert key. Absent if unspecified; null if it cannot be represented as one MIDI signature. */
  key?: ScoreKey | null;
  /** Active written quarter-note BPM. Present on every measure of a supported variable tempo map. */
  tempo?: number;
};
export type PlaybackSegment = { sourceStart: number; sourceEnd: number; playStart: number };
export type ScorePlayback = { segments: PlaybackSegment[]; totalBeats: number; expanded: boolean };
export type Score = {
  title: string;
  composer: string;
  tempo: number;
  beatsPerMeasure: number;
  parts: ScorePart[];
  measures: ScoreMeasure[];
  totalBeats: number;
  warnings: string[];
  xml: string;
  playback?: ScorePlayback;
};
