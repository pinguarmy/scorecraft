# Interface rules

ScoreCraft should feel like one music stand, not a control panel. These rules decide where a control goes and what text the interface shows. Read them before you add, move or reword anything in `src/components/`, `src/styles/` or `src/App.tsx`.

## The main flow

Import → Practice → Review → Export.

Practice is the everyday screen. Import, review and export support it. A new feature should make one of these four steps shorter or clearer. If it doesn't fit any of them, it probably doesn't belong in the interface.

## One control, one home

- Each state has exactly one control home, plus at most one place that echoes its current value.
- The summary row of the disclosure that holds a control is part of that control's home, not an echo.
- Exception: a fix-it button inside an error or warning, such as **Unmute** in the "all parts muted" warning.
- Keyboard shortcuts don't count as entry points.
- A pull request that adds a control must name the slot it uses and say what it replaced or removed. The [pull request template](../.github/pull_request_template.md) asks both questions.

## Slot table

These are the homes for the states that already have duplicates. "Remove" lists duplicates still in the code. Delete them when you work nearby; don't add new ones.

| State | Control home | Echo | Remove |
| --- | --- | --- | --- |
| Tempo | The number field and slider in `Transport`. The 75% and 100% preset buttons move here from `CurrentPracticePanel`. | — | The `paper-meta` line in `ScoreDesk`, including its key label and header BPM. |
| Loop | `PassageBar`, rendered by `ScoreView`. It holds **Select passage**, **Practice {count} measures from here** (the quick-loop button now in `CurrentPracticePanel`), **Edit range** and **× End loop**. | The practice summary in `Transport`, built by `score-helpers.ts`. | **End loop** in `Transport` and the loop toggle in `CurrentPracticePanel`. |
| Loop range by number | **Edit range** in `PassageBar` opens the start and end fields now in the `measure-group` disclosure of `CurrentPracticePanel`. This is the only keyboard path to set a loop. Move it; don't delete it. | Practice summary in `Transport`. | The `measure-group` disclosure once its contents have moved. |
| Follow written repeats, Jump to measure | **Playback options** in `CurrentPracticePanel`. Both move there from `measure-group`. | — | — |
| Current measure | **Jump to measure** in **Playback options**. | "Measure 02 / 08" in `Transport`. | The `paper-footer` in `ScoreDesk`. |
| Transposition | The stepper in **Playback options**. | Practice summary in `Transport`. | The key in `paper-meta` (removed with the tempo row). |
| Review | **Review and original** in the `review-notice` of `ScoreDesk`. | — | The second **Review and original** button in **Score options** (`ScoreDesk`). **Compare with original ↗** in `review-notice`; keep the one in `ReviewPanel`. |
| Keyboard shortcuts | The **?** button in `Masthead`. | — | **Keyboard shortcuts ↗** in `SoundSettings`. |

Delete outright: the **Local workspace** badge in `Masthead`, and "Matches the local library copy" in `ScoreDesk` when the score is saved normally.

## Target layout

To be decided. The overall layout after these removals — whether practice, review and export become separate views or dialogs, where settings live, and where the transport sits at each width — waits on a decision by the maintainer. Until it is written here, put new controls in the homes above.

## Text

- Beside a control, show at most one line of help. Longer explanations go in a help dialog.
- Show nothing in the normal state. Text appears when something needs attention: a warning, an error, or a state the musician didn't choose.
- Keep English and Chinese text in sync, as [CONTRIBUTING](../CONTRIBUTING.md) requires.

## Styles

- Use the custom properties defined in `src/styles/01-base-and-components.css` (such as `--ink`, `--paper` and `--line`) instead of literal colors and fonts.
- Don't add `!important`.
- Don't add numbered stylesheet files. Put rules with the component or feature they style.

## Remove before adding

After every five merged pull requests that change the interface, the next interface pull request only removes or merges. It adds no new control, panel or text.
