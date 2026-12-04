# Change notes

Each pull request that changes what musicians see or hear adds one file here, named after its branch with `/` replaced by `-`, such as `changes/fix-loop-tempo.md`. Write one sentence that says what changed for the musician, for example:

```md
Looping a passage now keeps the chosen tempo after reopening the score.
```

Separate files keep parallel pull requests from conflicting. When a version is released, the notes move into [CHANGELOG.md](../CHANGELOG.md) under that version and the files are deleted.
