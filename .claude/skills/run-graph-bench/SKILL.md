---
name: run-graph-bench
description: Use whenever graph-bench must run outside its own tests, to judge, walk or demonstrate it: a verifier's pass (verify-graph-bench-cli, verify-graph-bench-gui, their paired walk), a shakedown, the person's check. Builds the binary from a clean clone or a working tree into a scratch folder with its own home, serves the example Agent Servers, starts the instance, and stops only what it started. Not for developing graph-bench (the README) nor for judging it (the verify skills).
---

# Run graph-bench

> **Not yet proven.** Written 2026-12-03, before any product code existed. Sprint 1's shakedown (plan #1120, S30.1) is its proving pass: it writes in the real build command, the binary's path and the link's printed form, fixes every step the build contradicts, and removes this note.

Everything happens in one scratch folder of the run's own, `S` (`$TEMP/gbv-<stamp>`), never in the person's folders. A second run, even the same day, takes a new `S`: nothing is reused, so the instance, its port and its token start clean. In a paired walk the two verifiers share one `S`, made by the CLI verifier, which runs every step below; the GUI verifier only opens the link.

## 1. Build

The branch the scope names (sprint 1: `sprint-1-grounding`): a shakedown its working tree, a verify a clean clone, `gh repo clone Ovich/graph-bench "$S/repo" -- --branch <branch>`. Then the README's install, test and build commands (US1), the binary copied to `$S/bin/gbench.exe`. A command the README lacks or that fails is a finding, never worked around silently; if the README gives no build, the Windows artifact of the branch's latest CI run (`gh run download`), and that gap a finding. Every command bounded; none over 2 minutes in the foreground.

## 2. Its own home and shell

Set at the head of every shell call (a call starts fresh):

- sh: `export HOME="$S/home" USERPROFILE="$S/home" NO_COLOR=1 COLUMNS=100 PATH="$S/bin:$PATH"`
- PowerShell: `$env:HOME="$S\home"; $env:USERPROFILE="$S\home"; $env:NO_COLOR='1'; $env:COLUMNS='100'; $env:PATH="$S\bin;$env:PATH"`

List the person's real `~/.graph-bench` before and after: it must not change.

## 3. The servers (when the scope needs them)

The repository's examples, `examples/js-graph` on port 2024 and `examples/py-graph` on 2025, each served by its own `langgraph dev --no-browser --port <port>` as the example's README says (JS through `npx @langchain/langgraph-cli dev`, Python through `uv run langgraph dev`), in the background, with `ANTHROPIC_API_KEY` unset (the graphs list with no key, sprint 1 D25). Record each PID. **Ready** when `/ok` answers `{"ok":true…}` on `localhost` (JS listens on `::1` only, Python on `127.0.0.1` only), polled at most 60 s; past that, the start is a finding. Odd states (a port with nothing on it, a plain HTTP server, a listener that never answers, a port taken) are built in `S`, never in the clone's examples.

## 4. The instance

In an empty folder `$S/project`, outside any repository: `gbench`. It returns, the instance left running detached (sprint 1 D26), and prints the one-time link (`http://127.0.0.1:<port>/?t=<token>`, or as printed). Each `gbench` prints a fresh link; a link opens one session, so a script that opens one (the GUI's `frame-shots.mjs`) spends it: run `gbench` again for the next.

## 5. Stop

Only what this run started: `gbench --stop` from `$S/project`; each `langgraph dev` by its PID and child tree (`taskkill /PID <pid> /T /F`; a JS dev server leaves about six processes on Windows, Python an orphaned worker), then its port confirmed free; any file server by its PID. Never by name or pattern; never an instance or server this run did not start.
