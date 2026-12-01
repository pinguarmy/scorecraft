# Instrument samples and attribution

These recordings come from Nicholaus P. Brosowsky's tonejs-instruments, commit `622c2f1c32c8cfce4158ddc3eb26e518ddef37e5`. Upstream licenses its code under MIT and its **recordings under CC BY 3.0**.[11] ScoreCraft copied the 46 MP3 files without re-encoding, trimming or normalization. The [source manifest](source-manifest.json) records each file's root note, source URL, byte count, SHA-256 and upstream Git blob ID.

| Preset | Recorded instrument | Root notes | Files | Bytes |
| --- | --- | --- | ---: | ---: |
| `guitar-acoustic` | Acoustic guitar | D2 F2 Gs2 B2 D3 F3 Gs3 B3 D4 F4 Gs4 B4 D5 | 13 | 2,481,254 |
| `guitar-electric` | Electric guitar | E2 Fs2 A2 C3 Ds3 Fs3 A3 C4 Ds4 Fs4 A4 C5 Ds5 Fs5 A5 C6 | 16 | 1,643,136 |
| `bass-electric` | Electric bass | E1 G1 As1 E2 As2 E3 As3 E4 G4 | 9 | 2,777,224 |
| `strings` | Solo violin | G3 C4 G4 C5 G5 C6 G6 C7 | 8 | 2,575,620 |
| **Total** | | | **46** | **9,477,234** |

In filenames, `s` means sharp (`Fs` is F♯); C4 is MIDI note 60. Each instrument has several recorded root notes. For other pitches the player transposes a nearby recording. There aren't separate recordings for every pitch, velocity or articulation, and upstream supplies no sustain-loop points. The `strings` preset is a solo violin, not an ensemble.

## Original recordings

The upstream source list credits the following projects. The credit names below keep the upstream spelling.[12]

- **Iowa** (acoustic guitar): The University of Iowa's [Musical Instrument Samples](https://theremin.music.uiowa.edu/MIS.html) project permits unrestricted use of its recordings in projects. The upstream list neither identifies individual recordings nor labels the originals CC0.
- **Karoryfer** (electric guitar and bass): The [Karoryfer catalog](https://shop.karoryfer.com/pages/free-samples) identifies its free sample libraries other than Marie Ork as CC0. Some bass recordings match [Pastabass](https://shop.karoryfer.com/pages/free-pastabass). The specific electric guitar library has not been confirmed.
- **VSO2** (violin): The eight root notes match the original recordings in Versilian Studios' [VSCO 2 Community Edition solo violin](https://github.com/sgossner/VSCO-2-CE/tree/440300901dfe9275fd84e0b7763af1f8443ae62e/Strings/Solo%20Violin/Arco%20Vib), released under [CC0](https://raw.githubusercontent.com/sgossner/VSCO-2-CE/440300901dfe9275fd84e0b7763af1f8443ae62e/LICENSE).

CC BY 3.0 is the license tonejs-instruments states for its edited samples; it does not relicense the original recordings. Upstream trimmed silence, matched loudness, reduced noise and corrected some pitches.[1] ScoreCraft made no further edits to the MP3 files.

## Credit to include with a mix

> Instrument samples selected from tonejs-instruments by Nicholaus P. Brosowsky, CC BY 3.0. Original source credits: Iowa, Karoryfer, VSO2, as documented upstream. Source: https://github.com/nbrosowsky/tonejs-instruments/tree/622c2f1c32c8cfce4158ddc3eb26e518ddef37e5 . License: https://creativecommons.org/licenses/by/3.0/ . Selected MP3 recordings redistributed unchanged; playback may transpose, envelope and mix them. The strings preset uses violin recordings, not a string ensemble.

The [upstream README](UPSTREAM-README.md), [license](UPSTREAM-LICENSE.md) and [source credits](UPSTREAM-sample-source-info.txt) are unchanged copies from the pinned commit. See the full CC BY 3.0 [license text shipped with ScoreCraft](../piano/LICENSE.txt) or the [official legal code](https://creativecommons.org/licenses/by/3.0/legalcode.txt).

The recordings are licensed separately from the AGPL application. Attribution does not imply endorsement. This set includes neither Tone.js drum recordings of uncertain license nor FluidR3 SoundFont recordings. The bright piano uses EQ on the Salamander samples rather than a separate recording; synthesized instruments and electronic drums are not sampled performances.

## Sources

[1] https://github.com/nbrosowsky/tonejs-instruments
[11] https://raw.githubusercontent.com/nbrosowsky/tonejs-instruments/622c2f1c32c8cfce4158ddc3eb26e518ddef37e5/LICENSE.md
[12] https://raw.githubusercontent.com/nbrosowsky/tonejs-instruments/622c2f1c32c8cfce4158ddc3eb26e518ddef37e5/sample-source-info.txt
