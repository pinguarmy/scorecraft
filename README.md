# ScoreCraft

ScoreCraft lets you hear a score before you play it. Open a MusicXML or MXL file, choose a few measures, and loop them at your own tempo. You can listen to one instrument in an ensemble or practice each hand of a piano part separately. If you only have a PDF or a photo of printed staff notation, ScoreCraft can turn it into an editable score on your computer.

## Get ScoreCraft

**Mac users: do not install the v0.7.0 DMGs for Apple Silicon or Intel.** The apps in both disk images fail strict code-signature verification and lack Apple notarization. [Run from source](#run-from-source) for now. A future stable Mac release must pass verification with a trusted Developer ID signature and Apple notarization.

The desktop app bundles the player, recordings, Audiveris, Java and the English text-recognition model. You do not need to install Node.js, Java or Chrome to use a desktop package.

| Platform | Where to start |
| --- | --- |
| Windows x64 (Intel or AMD) | On the [v0.7.0 release page](https://github.com/pinguarmy/scorecraft/releases/tag/v0.7.0), choose `ScoreCraft-0.7.0-win-x64-setup.exe`, or extract the entire portable ZIP and open `ScoreCraft.exe`. |
| Ubuntu desktop x64 (Intel or AMD) | On the [same release page](https://github.com/pinguarmy/scorecraft/releases/tag/v0.7.0), choose `ScoreCraft-0.7.0-linux-amd64.deb` and open it with your software installer. |

The installers are v0.7.0. This README describes the source on `main`; changes since v0.7.0 are listed under Unreleased in the [changelog](CHANGELOG.md).

See the [desktop guide](docs/DESKTOP.md) for system requirements, backups and release checks. ScoreCraft supports English and Simplified Chinese. On first use, it follows your browser's language when supported and falls back to English otherwise. You can switch languages in the app; it remembers your choice the next time you open it.

## Run from source

Clone this repository or unpack `scorecraft-source.zip` for a specific release. Use [Node.js](https://nodejs.org/) 22.13 or later in the 22.x series, or version 24 or later. In the project directory, run:

```sh
npm ci
npm run build
npm start
```

Open <http://127.0.0.1:4381> and keep the terminal open. Try *First Light*, the built-in eight-measure piano piece. You can play it, change the tempo and export it without a recognition engine.

To scan PDFs or photos in the source version, install Audiveris first. On an Apple Silicon Mac, run `npm run setup:omr`; it also builds ScoreCraft's fixes for Audiveris. When those fixes change, `npm run doctor` says so and `npm run setup:omr -- --patch-only` rebuilds them. On other platforms, install [Audiveris](https://github.com/Audiveris/audiveris/releases) and set `AUDIVERIS_BIN` to its executable path. Run `npm run doctor` to check the setup, then restart ScoreCraft.

## Practice and save

1. Open a MusicXML or MXL score, or scan a PDF, PNG or JPEG. Drop or choose several files at once and each becomes its own score in **My scores**; scans run one after another. Compare a scan with the original before practicing, especially pitches, rhythms and time signatures.
2. Choose **Select passage** and tap its first and last measures. Tap the same measure twice to practice just that one. Press **Play** when you’re ready. To enter a range by number, open **Measure controls**. On a phone, you’ll find it under **Practice and tools**, along with the part controls and the count-in under **Playback options**. ScoreCraft saves your passage, tempo and position.
3. Export the full score as MusicXML to edit it elsewhere. To share what you practiced, export the whole piece or just the passage as MIDI or WAV. MIDI uses the receiving player's sounds; WAV keeps the sounds you chose in ScoreCraft.

ScoreCraft opens UTF-8 scores, UTF-16 scores with a byte order mark, and scores that declare a browser-supported legacy encoding such as ISO-8859-1. This works for both MusicXML and MXL. If a file cannot be decoded, re-export it as UTF-8 MusicXML in your notation app. ScoreCraft downloads MusicXML in UTF-8.

While a loop is playing, jumping outside it pauses at the measure you chose. The loop stays on: press Play to restart at its first measure, or turn looping off to continue from the new position. Moving within the loop does not interrupt playback.

**Review score** can show which pitches differ from the retained scan result, even after reopening. Restore a note if you want the recognizer's pitch back; use the original page to decide what is musically correct. With eight or more scores, **My scores** lets you search by title, composer or source filename.

Recognition is for printed staff notation, not handwriting, numbered notation, tablature images or audio. Some markings display without affecting playback; see [notation and playback support](docs/NOTATION_SUPPORT.md).

## Your files

Scores, scans and playback stay on your computer. You don't need an account or an API key. The desktop library lives in your user account's application data, separate from the app. In a source checkout, back up `.data/library` for saved scores and practice settings. Scan originals and recognition results live in `.data/jobs`; startup clears jobs older than seven days without deleting saved corrections. Export important scores as MusicXML. Browser history is not a backup.

Opening and saving have different size limits: the app accepts a MusicXML or MXL file up to 20 MiB, but the local library stores at most 8 MiB of uncompressed XML per score. Choose **Download MusicXML backup** beside the save status if a score is too large to save, or if another window has edited the same score. The file keeps your corrections in the original key without overwriting the library copy. Use the regular MusicXML export when you want your practice transposition applied.

Local files are not encrypted. Keep the data directory private and the server on `127.0.0.1`; it has no user authentication or account isolation.

## Development and licensing

`npm run dev` serves the development app at <http://127.0.0.1:4380>. `npm run check` runs type checking, linting, unit tests and the source archive file-list check. Formatting, browser tests and desktop package checks run separately; see [Contributing](CONTRIBUTING.md) and the [architecture guide](docs/ARCHITECTURE.md).

The code uses [AGPL-3.0-or-later](LICENSE). `npm run package:source` builds `.data/source.zip` from the files tracked in this repository, excluding user scores, scans, logs, dependencies and the recognition engine. The original [example scores](public/samples/README.md) use CC0. Recordings, bundled tools and other third-party works retain their [own licenses](THIRD_PARTY_NOTICES.md).
