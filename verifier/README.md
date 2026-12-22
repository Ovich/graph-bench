# Verifier kit

How graph-bench is verified: a prepared environment, a catalogue of flows, and roles that keep setting up apart from judging (design: `%USERPROFILE%\charrette_appdata\docs\graph-bench\2026-12-22-verifier-kit.module.md`). Dev tooling only, never in the npm package.

| Path                                               | What it holds                                                                                             |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [FLOWS.md](FLOWS.md)                               | The flows: what each walk covers, its env and fixtures, its steps, how it is judged, the source it covers |
| [checks.md](checks.md)                             | The per-verb detail checks some flows point at                                                            |
| [regression-checklist.md](regression-checklist.md) | The C1 regression checklist, the "C1 n" of FLOWS.md                                                       |
| `env/up.ts`                                        | `--out <dir> [--fixtures all\|<names>]`: the prepared environment, then `env.json`                        |
| `env/fresh.ts`                                     | `--out <dir> [--packed <dist/npm>] [--skill <checkout>]`: the fresh-install environment, then `env.json`  |
| `env/restart.ts`                                   | `--env <env.json> --code`: restarts only what serves the code                                             |
| `env/health.ts`                                    | `--env <env.json>`: every port answers and the fixtures are in the records; prints ok or what is missing  |
| `env/down.ts`                                      | `--env <env.json>`: stops what it started, by PID                                                         |
| `env/env-json.ts`                                  | `env.json`'s shape                                                                                        |
| `select.ts`                                        | `<base>..<head>`: the flows whose surfaces a change touched                                               |

## Roles

- **Setup seat.** Runs `up` or `fresh`, then `health`, and posts the `env.json` path. On "delivered <sha>" it runs `restart --code`; at the close, `down`. It never judges and never fixes.
- **Verifier.** Reads this file and FLOWS.md, picks flows, walks them, judges. It never sets up and never edits a fixture: it does only what a flow's steps do as a user, and asks the setup seat for anything else (a server stopped, the stand-in's mode, a fixture missing). The one exception is the `fresh` init flows, where the init is the product under test.
  - **One verifier walks a flow whole**: it drives the CLI and looks at the page for the same flow, so cause and effect stay in one head. There is no CLI verifier beside a GUI verifier.
  - It reads the page through the Playwright accessibility snapshot, and takes a screenshot only for what is visual (layout, contrast, cuts). That keeps a whole walk in one context.
  - **Shakedowns and scoped re-checks:** one verifier.
  - **Full walk:** two or three verifiers, split by FLOWS.md's groups, each walking CLI and page for its own flows; plus one page-design pass (sizes, themes, keyboard, prototype fidelity) with no CLI.
  - How to judge stays in the skills: `verify-graph-bench-cli` (the CLI's rules and weights) and `verify-graph-bench-gui` (the page's). What to walk is here.
- **Orchestrator.** Judges the rows, routes the fixes, tells the setup seat when to restart.

## Never touch

- `~/.graph-bench` (the person's home), real API keys, `C:\JOBAPP*`, ports 2024, 2025 and 4174.
- Every environment runs in a temp home with `GBENCH_NO_HUB=1` and `ANTHROPIC_API_KEY`, `GBENCH_ANTHROPIC_API_KEY` unset, against the stand-in model, at $0. `env.json`'s `never_touch` repeats the list.
- Stop only the processes your env started (`env.json`'s `pids`).

## Getting an environment

The verifier never runs these: the setup seat does, and posts `env.json`'s path.

- **prepared**: `bun verifier/env/up.ts --out <dir>`, then `bun verifier/env/health.ts --env <dir>/env.json` until it says ok. Both example servers, the JS intake app under `gbench record`, every feed scenario; the fixtures by name in `env.json`.
- **fresh**: `bun verifier/env/fresh.ts --out <dir>`. A plugin fresh install, nothing started:
  - `candidate/`: the build under test, packed (`bun run pack:npm --only <this host>`; `--packed <dist/npm>` reuses a pack);
  - `project/`: `examples/js-graph`'s tracked files in a git repository of their own;
  - `home/`: an empty bench home;
  - `plugin/`: the skill checkout's tracked files (default `C:/GBENCH/wt/skill-lean`, read only);
  - `shell-head.sh`, `shell-head.ps1`: the lines that put a shell in this env (its home, no hub, no key);
  - `env.json` with `kind: "fresh"` and `fresh.install`, the line a newcomer runs in `project/`. When the skill pins another version than the candidate's, `fresh.skillPin` says so: the skill's `npx -y graph-bench@<pin>` line would fetch the registry's build.
- **upgrade** (F-upgrade): not built yet. A home made by the previous release, its records and a hooked app of that build running.

Packing compiles the page and a binary: run it only with 8 GB free.

## Picking flows

| Scope in the brief            | Flows                                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------------------- |
| Findings to re-check          | The flows whose Covers or Judge name each finding                                         |
| A change range                | `bun verifier/select.ts <base>..<head>`: the flows whose Surfaces match the changed files |
| Full walk (release candidate) | Every flow, both shells, every page size and theme                                        |

The report opens with the flows walked and why, and the flows skipped and why. A flow whose test is named under Scripted has its assertions run in the suite; the walk judges what a test can't.
