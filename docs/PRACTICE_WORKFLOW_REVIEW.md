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

## What changed after the review

1. **Seeking outside a loop.** Seeking outside the active range now pauses at the requested position. The loop stays set, so you don't have to enter its start and end again.
2. **Keeping a large score.** A score can open but exceed the local library's 8 MiB XML limit. In that case, download the MusicXML backup to keep your corrections in the original key. Changing the practice key doesn't change the backup.
3. **Finding a changed note.** In **Review score**, choose **Locate** beside a scan difference. It selects that note in the editor and shows its beat on the page. On a narrow screen the tools close so you can see the score. **Restore** is a separate action: use it only if you want the pitch from the scan result. Tapping the engraving still seeks to a measure; it doesn't select individual noteheads.

Checks include real Chromium, an Electron renderer, generated PDFs and controlled persistence failures. Small-viewport checks used browser emulation, not physical iOS hardware. This review does not change the macOS public-signing requirements in the [desktop guide](DESKTOP.md).
