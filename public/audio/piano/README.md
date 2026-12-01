# Salamander Grand Piano samples

Alexander Holm recorded a Yamaha C5 grand piano with two AKG c414 microphones for Salamander Grand Piano.[6][2] The recordings are licensed under [Creative Commons Attribution 3.0 Unported](https://creativecommons.org/licenses/by/3.0/).

The 30 MP3 files here come from the [Tonejs/audio Salamander directory](https://github.com/Tonejs/audio/tree/efd8296360f9526e379bfbe5c1698ff54d6a1d34/salamander) at commit `efd8296360f9526e379bfbe5c1698ff54d6a1d34`. Root notes span A0 to C8 in minor thirds. The original filenames use `Ds` for D♯ and `Fs` for F♯.[7]

## Attribution

> Piano samples: Salamander Grand Piano by Alexander Holm, CC BY 3.0. Web MP3 subset from Tonejs/audio, commit efd8296360f9526e379bfbe5c1698ff54d6a1d34. Source: https://sfzinstruments.github.io/pianos/salamander/ . License: https://creativecommons.org/licenses/by/3.0/ . Samples redistributed unchanged; playback may transpose, mix and envelope the recordings.

When distributing the samples or an adapted recording, credit the author, link to the source and license, and identify your changes. CC BY 3.0 permits copying, adaptation, distribution and public performance. It does not imply endorsement by Alexander Holm, Yamaha or AKG.[5] Bundling the samples does not put them under ScoreCraft's AGPL license or change anyone's rights in the score being played.

- [README](README) is a byte-for-byte copy of the upstream file at the pinned commit. It retains the author's credit, recording notes and `CC-by` license statement.[6]
- [LICENSE.txt](LICENSE.txt) is the complete, unchanged English legal text from Creative Commons.[5]
- [source-manifest.json](source-manifest.json) lists each sample's MIDI root note, local path, byte count, SHA-256, upstream Git blob ID and pinned source URL.

## What's in the subset

The full Salamander library describes 48 kHz/24-bit recordings, 16 velocity layers, hammer noise and resonance-release samples.[6][2] ScoreCraft ships all 30 MP3s in the Tonejs/audio directory, one per root note, totaling 2,012,677 bytes. It has not re-encoded, trimmed or normalized them.[7] The player can transpose a recording and shape its volume over time, but this subset has no velocity layers, full SFZ instrument, pedal samples or resonance set.

The app loads the files from `/audio/piano/` on the same origin. It doesn't contact GitHub or a CDN during playback. The source URLs document provenance. Hash checks verify file identity; playback, browser decoding and offline WAV export need separate integration tests.

## Sources

[2] https://sfzinstruments.github.io/pianos/salamander
[5] https://creativecommons.org/licenses/by/3.0/legalcode.txt
[6] https://raw.githubusercontent.com/Tonejs/audio/efd8296360f9526e379bfbe5c1698ff54d6a1d34/salamander/README
[7] https://api.github.com/repos/Tonejs/audio/contents/salamander?ref=efd8296360f9526e379bfbe5c1698ff54d6a1d34
