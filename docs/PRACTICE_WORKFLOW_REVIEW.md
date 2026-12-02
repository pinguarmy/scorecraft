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

## Returning to a rehearsal (baseline `ff74989`)

The task was to come back to yesterday's passage, not just to open a file. We used a local library of nine synthetic scores, three with the same title. We rehearsed the oldest entry at 72 BPM in a loop spanning measures 9–12 and paused in measure 10. This was a browser walkthrough at 1440 × 900 and 390 × 844, not an observation of first-time musicians.

| Task | What happened | Product decision |
| --- | --- | --- |
| Bring a score to the stand | MusicXML and MXL opened without scanning. A real Audiveris run on the public First Light PDF produced the same pitches, onsets and lengths for all 38 notes in the eight-measure reference score. It did not recover the reference's 88 BPM and warned that playback would start at 100. | Keep direct import, the sample and scan review. This one clean PDF is not a recognition accuracy benchmark. |
| Repeat two bars slowly | First Light played measures 5–6 repeatedly at 66 BPM, and continued past them after leaving the loop. Selecting that passage meant entering two measure numbers; on the phone those fields were in a sheet that covered the notation. Tapping the score could seek, but could not select the passage. | Next, test whether choosing the two measures on the page makes practice easier without changing what an ordinary tap does. Keep the numeric controls for keyboard users. |
| Recover the last passage in a fresh tab | The rehearsed piece remained ninth, below the initial viewport on both layouts. The first screen offered import and the sample. Search and the composer/filename distinguished the right copy **if** the musician remembered what to search for. | Prioritize identifying the last score on arrival, rather than rewriting the library or adding another save operation. |
| Play after reopening | Once we selected the right copy, the cursor was already in measure 10, at 72 BPM with measures 9–12 looped. It stayed silent until Play. | Keep opening and starting audio separate. The saved rehearsal state already does its job. |

## Sending rehearsal tracks to other singers (baseline `72000b0`)

We made an eight-measure SATB score called *Harbour Lights* and downloaded practice files from the browser. A full-length soprano MIDI at 120 BPM and a full-length alto MIDI both had the suggested name `Harbour Lights.mid`. Their contents were different: each contained eight note-on events, all on the intended singer’s track. Choosing measures 3–4 for the alto at 90 BPM produced the correct two-note excerpt, but the suggested filename identified only the piece and the measure range. The director had to rename the files to tell singers which recording was theirs.

The music itself did not need to change. Make the mix, tempo and range legible at download time and in the resulting practice filenames. Keep whole-score and excerpt export separate: looping two bars to check them should not silently shorten the file the director sends. MusicXML is the complete score, not a recording of the current mix.
