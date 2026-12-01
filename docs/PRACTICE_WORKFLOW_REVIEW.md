# Practice workflow review

Starting point: `caee545` (December 2026). This review used public fixtures and isolated libraries, not anyone's personal scores. It followed opening a score, rehearsing it, correcting a scan, reopening it and taking a copy away. These are observed task failures, not user research or a performance benchmark.

| What someone tried | What went wrong | What to try now |
| --- | --- | --- |
| Print a 96-measure piece in horizontal page mode | Print output included the page-turn buttons but lost the final measures. | Print from either reading mode. In Chrome, the resulting three-page PDFs included the annotations at measures 1, 25, 49, 73 and 96. Closing the dialog restores the reading mode. |
| Practice First Light, measures 5–6, with a count-in | The countdown said measure 1 even though the piano entered at measure 5. | Set the loop, stop, then start again. Both the countdown and the playback cursor use the loop's actual entry measure. |
| Check a pitch after correcting and reopening a scan | The editor called the edited pitch “original.” Undo history ended when the score closed. | Open Review score to compare the current pitches against the retained recognition result. Restore a matched pitch without replacing the whole score. The scan result is not proof that the pitch on paper is correct. |
| Reopen one of two scores with the same title | A 40-score library had only a scrollable list. Neither the composer nor the source file distinguished duplicates in that list. | Libraries with eight or more entries have a search field. Title, composer and source can be combined; filtering does not change which copy is saved. |
| Read keyboard help on a short landscape screen | On an 844 × 390 viewport the return button was clipped, the score could scroll behind the dialog, and closing help could lose focus inside Tools. | The list scrolls inside the dialog. Escape closes help and returns focus to its launcher, including inside the compact Tools sheet. |
| Keep the original scan or recording credits from the desktop app | The link promised a new tab, but the desktop app intentionally blocks new windows. | Save the original or download the recording credits through the desktop file dialog. The web app still offers the browser link. |
| Open a scan the moment it reports completion | A delayed or failed write of the job record could expose a finished score and then report failure for the same job. | The job remains running until the result's status has been written successfully. A failed write no longer briefly presents the score as ready. |

## Next design decisions

1. **Seeking outside a loop.** Seeking before and after the active range during playback does not behave symmetrically. Decide whether an explicit seek should leave the loop or stay within it. Test that choice with a musician working on a short passage before changing playback semantics.
2. **Large scores and durable saves.** The import limit (20 MiB) and the local library's XML limit (8 MiB) serve different purposes. A large score may open but not fit in the library. Make the export-and-backup path apparent before edits accumulate; do not silently raise storage limits or imply an unsaved score is safe.
3. **Finding a note on a small score.** The current editor can select notes by measure and part; a click on the engraving seeks to a measure. Evaluate direct note selection with chords, repeats and small touch targets before promising note-level accuracy.

Checks include real Chromium, an Electron renderer, generated PDFs and controlled persistence failures. Small-viewport checks used browser emulation, not physical iOS hardware. This review does not change the macOS public-signing requirements in the [desktop guide](DESKTOP.md).
