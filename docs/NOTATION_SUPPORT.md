# Notation and playback support

Reading a page, displaying a score and playing it are separate tasks. For example, selecting a guitar sound changes playback; it doesn't make the scanner recognize a photo of tablature.

| What you have | What ScoreCraft can do |
| --- | --- |
| PDF, PNG or JPEG of printed staff notation | The desktop app runs its bundled Audiveris locally. The browser version needs an installed engine. Compare the recognized score with the original before practicing. |
| MusicXML or MXL with pitches and durations | Display, play and export the score without scanning. This includes staff notation for piano, guitar, bass, voice and other instruments. |
| MusicXML for transposing instruments | The score and note correction show the written pitch. Playback, MIDI and WAV use the sounding pitch when MusicXML gives a whole-semitone `<chromatic>` interval (plus any `<octave-change>`) for the whole part at the start of a measure. For example, written C4 for a B-flat clarinet sounds as B♭3. The practice transpose control shifts both by the selected amount. |
| MusicXML lead sheet with named chord symbols | Transposing a score also transposes named chord roots and slash bass notes. For example, moving Dm/F up one semitone gives E♭m/G♭. A chord symbol does not generate an accompaniment. |
| Guitar or bass MusicXML with string, fret and pitch information | The renderer can display tablature. Playback uses the pitches encoded in MusicXML; it doesn't guess the tuning from strings and frets alone. ScoreCraft cannot scan tablature-only images or read ASCII tabs. |
| MusicXML with drum mappings | Play notes that specify a MIDI percussion instrument. ScoreCraft warns about unmapped notes and skips them rather than guessing from their position on the staff. Check the mappings after scanning a drum score. |
| Numbered notation, handwriting, lyrics with chord symbols, or an audio recording | ScoreCraft doesn't transcribe these inputs or generate an accompaniment for them. |

With **Follow written repeats** on, playback and full-score MIDI/WAV exports take the first ending on the first pass and the second ending on the return. For example, if measures 2–3 repeat, measure 4 is the first ending and measure 5 is the second, the order is **1, 2, 3, 4, 2, 3, 5, 6**. Switching repeats off plays measures 1–6 straight through. Selecting a passage for export plays just those measures once. MusicXML keeps the original repeat signs and brackets.

This applies to ordinary two-pass repeats with matching first- and second-ending brackets in all parts. If an ending is incomplete or the repeat layout is ambiguous, ScoreCraft warns and plays in written order. Complex repeats, slides, bends, pedal marks and some ornaments or expression markings may appear on the page without playing as written. If ScoreCraft reports a recognition or layout warning, check that passage against the original.

ScoreCraft follows explicit numeric tempo changes at measure starts. The speed control sets the **starting tempo** for the piece; later measures keep their relative speeds. For example, if a piece starts at 120 BPM and changes to 60, setting the starting tempo to 90 makes the later passage play at 45. Starting a loop or exporting an excerpt in that passage starts at 45, not 90. MIDI and WAV follow the same timing as playback.

Speeds are in quarter notes per minute. Written and practice speeds are limited to 20–400 BPM. The controls take whole BPM; a later passage can have a fractional speed. If written tempo changes cannot be placed reliably (for example, conflicting markings from different parts or a change within a measure), ScoreCraft warns and uses a single tempo. It does not infer a gradual speed change from text such as *ritardando*.

A part with staff-specific transposition, a mid-measure transposition change, octave doubling or an invalid or fractional transposition falls back to written pitch with a warning. Drum mappings keep their original keys. ScoreCraft does not infer transposition from an instrument name or change the selected playback sound. Saved scores keep their MusicXML and need no conversion or re-import.

The metronome and count-in use two dotted-quarter pulses in a full 6/8 measure, three in 9/8 and four in 12/8. At 120 quarter notes per minute, a 6/8 bar lasts 1.5 seconds and clicks twice, 0.75 seconds apart. This grouping changes the clicks, not the tempo or the length of a pickup. Other meters, including ambiguous ones, keep the quarter-note click.

When dynamics apply to the whole part, all voices follow the mark at the beat where their notes start. For example, a change from *p* to *f* on the second beat leaves the first beat quiet in both voices. ScoreCraft uses fixed levels for *ppp* through *fff*, unless the same direction gives a numeric playback level. Staff-specific, voice-specific and offset markings do not have separate timing support.

MIDI export writes explicit time signatures shared by all parts, including the click unit and changes at measure boundaries. Excerpts start with the signature active in the first selected measure. Expanded repeats restore the signature active at each return.

MIDI uses one time signature at a time and cannot clear it once set. ScoreCraft omits the time-signature map if the exported passage includes conflicting or partially specified part meters, staff-specific meters, mid-measure changes, additive or composite signatures, free meter or unsupported number pairs. A wholly unspecified starting meter has no marker; an explicit change later can still be exported. ScoreCraft never writes a 4/4 marker just because the source gives no signature. MIDI editors may show their own default grid, and a pickup or irregular bar can still appear differently in that grid. These markers do not change note timing.

MIDI also records explicit major and minor keys shared by all parts. Key changes at measure boundaries follow the playback order, including repeats. A MIDI excerpt starts with the key active in its first measure and plays the selected measures once in written order. Practice transposition shifts the key along with the notes. For transposing instruments, the MIDI key is at concert pitch. ScoreCraft uses the written-to-concert interval only when MusicXML gives enough information to spell that key.

ScoreCraft does not infer major or minor from the number of flats or sharps. It leaves out the key-signature map when parts disagree, a key applies only to one staff, a change falls mid-measure, or a key cannot be written in MIDI. MIDI cannot clear a previous signature. When no part specifies a starting key, the first marker can appear at a later explicit change. Key markers do not change how the notes play.

References: [Audiveris recognition limits](https://audiveris.github.io/audiveris/_pages/reference/limitations/), [Audiveris tablature handling](https://audiveris.github.io/audiveris/_pages/guides/specific/tablature/), [MusicXML instrument transposition](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/transpose/), [MusicXML percussion mapping](https://www.w3.org/2021/06/musicxml40/musicxml-reference/elements/midi-unpitched/).
