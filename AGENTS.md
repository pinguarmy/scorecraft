# Notes for coding agents

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. It covers setup, the checks to run and how to keep the source archive public.

## Interface changes

- Before you add, move or reword anything in `src/components/`, `src/styles/` or `src/App.tsx`, read [docs/UI.md](docs/UI.md). Each control has one home; name the slot you use and what you replaced or removed.
- Only one agent at a time changes those three paths. If another open pull request already changes them, wait for it to merge or work on something else.

## Pull requests

- If the maintainer has set up an account for agents, work under that account.
- Never apply the `ui-approved` label. Only the maintainer applies it.
- Fill in the [pull request template](.github/pull_request_template.md).
