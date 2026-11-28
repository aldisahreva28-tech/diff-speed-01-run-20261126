# Diff Speed — faster drop-in for makefun-diff 1.0.0

[![make.fun bounty](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/aldisahreva28-tech/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/aldisahreva28-tech/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

A faster drop-in for make.fun's own `makefun-diff` 1.0.0 that returns
byte-identical patches for every input. `solve.js` interns each case's lines
to integer ids (fresh per case, nothing cached between cases) and runs
Myers's greedy search over `Int32Array` V-snapshots with no per-step
allocation, reproducing makefun-diff's exact tie-break (deletion preferred
when deletion and insertion reach the same point) and its exact patch
format. `main.ts` is the harness driver: it reads every case from
`/input/cases.json`, answers each one alone with `run()`, and writes
`/output/answers.json`.

Entry for the make.fun bounty
[Diff two texts faster, 27 November 2026](https://make.fun/bounty/diff-speed-01-run-20261126).
