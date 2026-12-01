/** Practice transpose specifies semitones, not a diatonic interval. Use the same
 * enharmonic spelling in MIDI and MusicXML exports. Moving by one semitone
 * advances seven steps around the circle of fifths, modulo twelve. */
export function transposeFifths(fifths: number, semitones: number): number {
  if (semitones % 12 === 0) return fifths;
  const fifthsFromDFlat = fifths + (semitones % 12) * 7 + 5;
  return (((fifthsFromDFlat % 12) + 12) % 12) - 5;
}
