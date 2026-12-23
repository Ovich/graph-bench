# C1 regression checklist (rule 6)

Every C1 re-walk runs all of this, not only the majors. A step that fails here after it once passed is a regression, and that fix is reverted and redone (rule 7).

Every gbench command runs with the test-home rule: GBENCH_HOME set to a temp folder, GBENCH_NO_HUB=1 unless the step needs the own-home hub, and no keys. The stand-in only, $0.

## CLI (sh and Windows PowerShell 5.1)

1. Bare `gbench` and `doctor` find a record-served server (JS) and a `--config` Python server. Bare `gbench` shows the whole status: hook build, instance, recording, pool, experiment, judge files, budget.
2. `record --ok '<w>' -- <serve>`:
   - the words are shown;
   - after the app ends, recording stays on with "(no hooked app running)";
   - a restart needs no new yes;
   - `record off` withdraws the words.
3. Store capture and runs:
   - `show <run> --store` lists the seed, the calls, the changes and the misses;
   - "searched outside the seed" is listed apart from the misses, in the recorded view and the replay view;
   - the configurable keys left out are named;
   - a seeded run with `--thread <uuid>` runs; a non-UUID `--thread` is refused before sending;
   - a seeded run that fails is failed at every level and never kept.
4. Whole-graph experiment, `start` → `--dry-run` → `start` → `try` → `finish`, with a rule judge answering `gbench judge`:
   - each line prints the judging-agent line once;
   - `judge` waits and never ends early;
   - a reader change re-asks with 0 replays (the stand-in gets 0 new requests);
   - `try --cases 2`, then `--cases 4`: only the two new cases are replayed; the cases run on, of those recorded, are one number in every verb and on the page.
5. 429 through a 429 proxy: retry-after is honoured; a try gives up after 3; no cost is charged.
6. Labs: `lab --new`, `resend`, `show lab:<n>`.
7. Purge:
   - `projects` shows the size split;
   - every purge form works: run, thread, graph, `--older-than`, `exp:<n>`, `--versions`, `--all`;
   - store tables are at 0 after `--all`;
   - a blank `thread:` is refused;
   - `--stop` leaves the app's server running;
   - purge `--all` keeps the recording state ("recording stays on").
8. Gather on a synthetic two-checkout home, both homes holding `judges/<hash>`:
   - the spend is summed exactly;
   - the judges' folders are placed correctly;
   - interrupted after the move, it pauses (exit 3), then resumes to the exact sum.
9. A text/plain POST gets 415 on the instance API and 405 on `/`. The hub's 415 is tested on the own-home hub.
10. Every `next:`, `ask:` and `fill:` line runs as printed. Exit codes follow the convention, and `--help` agrees.
11. No key in any home.

## Page (1920, 1536, 820, 390; light and dark)

12. The Record switch shows the same line as the CLI, including rec, since, by and "(no hooked app running)", and its POST gets 200.
13. Record on/off and purges show live: the switch, 0 runs, a purged experiment gone with a next step.
14. The Experiments list follows live: setup, replaying with time left, then the result.
15. The verdict words, grid figures and intervals equal the CLI's. At 1920, the results and the first cases are in view.
16. The Store view: "searched outside the seed" has its own pill and is never a miss. The numbering and the changes equal the CLI's. By item, as its prototype (doc 1356, D1-1): what the run wrote (and missed) first, one row each as `namespace › key`, no namespace headings; the reads after them, one "N read in <namespace>" fold each; the filter before the pills.
17. The restart and disconnected banners. The console stays quiet.
18. The hub button appears only for this home's own hub, never on a NO_HUB bench.
19. The projects index on an own-home hub (own port): the split and what goes when.
20. A full keyboard walk. Nothing is cut and nothing scrolls sideways at 1536 and 1920. 4.5:1 contrast.
21. The parity test (T126) passes.
