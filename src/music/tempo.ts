/** Quarter-note BPM limits for score parsing, playback and practice controls. */
export const TEMPO_MIN = 20;
export const TEMPO_MAX = 400;

export function clampTempo(bpm: number): number {
  return Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, bpm));
}
