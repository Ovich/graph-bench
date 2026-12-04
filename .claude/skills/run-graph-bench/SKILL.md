---
name: run-graph-bench
description: Use whenever graph-bench must run outside its own tests, to judge, walk or demonstrate it: a verifier's pass (verify-graph-bench-cli, verify-graph-bench-gui, their paired walk), a shakedown, the person's check. Builds the binary from a clean clone or a working tree into a scratch folder with its own home, serves the example Agent Servers, starts the instance, and stops only what it started. Not for developing graph-bench (the README) nor for judging it (the verify skills).
---

# Run graph-bench

Everything happens in one scratch folder of the run's own, `S` (`$TEMP/gbv-<stamp>`), never in the person's folders. A second run, even the same day, takes a new `S`: nothing is reused, so the instance, its port and its token start clean. In a paired walk the two verifiers share one `S`, made by the CLI verifier, which runs every step below; the GUI verifier only opens the link.

## 1. Build

The branch the scope names (sprint 1: `sprint-1-grounding`): a shakedown its working tree (a detached worktree, `git -C <repo> worktree add --detach <path> <sha>`), a verify a clean clone, `gh repo clone Ovich/graph-bench "$S/repo" -- --branch <branch>`. Then the README's commands (US1: `bun install`, `bun test`, `bun run typecheck`, plus `bunx biome check .`). Then the README's build, the one CI runs (`bun run build`, the page then `dist/gbench.exe`), from the checkout's root:

```sh
bun run build
mkdir -p "$S/bin" && cp dist/gbench.exe "$S/bin/gbench.exe"
```

Both take under 5 s; the binary is about 115 MB. A command the README lacks or that fails is a finding, never worked around silently. Every command bounded; none over 2 minutes in the foreground.

## 2. Its own home and shell

`S` is made once, `$TEMP/gbv-<stamp>`, and its Windows form (`C:/Users/…/Temp/gbv-…`) written down for the calls that follow. Set at the head of every shell call (a call starts fresh):

- sh: `S=$(cygpath -u "<S>"); export HOME="$S/home" USERPROFILE="$S/home" NO_COLOR=1 COLUMNS=100 PATH="$S/bin:$PATH"`. **The POSIX form is required**: a `C:/…` entry in `PATH` splits on its colon and `gbench` is not found (exit 127).
- PowerShell: `$env:HOME="$S\home"; $env:USERPROFILE="$S\home"; $env:NO_COLOR='1'; $env:COLUMNS='100'; $env:PATH="$Sin;$env:PATH"`

**The swarm board's CLI reads its store from the real `HOME`**: run every `swarm.mjs` call from `C:/graph-bench` in a shell where `HOME` was not moved (a subshell for the `gbench` calls), else it answers `unknown member`.

List the person's real `~/.graph-bench` before and after (`find "$USERPROFILE/.graph-bench" -exec stat -c '%n %Y %s' {} \;`, run before `HOME` is moved): it must not change. It may already hold a record from a builder's run; only a change during the pass counts.

## 3. The servers (when the scope needs them)

The repository's examples, `examples/js-graph` on port 2024 and `examples/py-graph` on 2025, with `ANTHROPIC_API_KEY` unset (the graphs list with no key, sprint 1 D25). Install first, bounded: `npx -y yarn@1.22.22 install` in `js-graph` (about 7 s), `uv sync` in `py-graph` (about 3 s). Then each served by its own `langgraph dev --no-browser --port <port>` as the example's README says, started detached so it outlives the shell call, its PID recorded:

```powershell
$js = Start-Process cmd.exe -ArgumentList '/c','npx @langchain/langgraph-cli dev --no-browser --port 2024' -WorkingDirectory <examples>\js-graph -RedirectStandardOutput "$S\js.out" -RedirectStandardError "$S\js.err" -WindowStyle Hidden -PassThru
$py = Start-Process cmd.exe -ArgumentList '/c','uv run langgraph dev --no-browser --port 2025' -WorkingDirectory <examples>\py-graph -RedirectStandardOutput "$S\py.out" -RedirectStandardError "$S\py.err" -WindowStyle Hidden -PassThru
```

**Ready** when `/ok` answers on `localhost` (JS `{"ok":true}`, listening on `::1` only; Python `{"ok":true,"services":{…}}`, on `127.0.0.1` only), polled at most 60 s (about 6 s in practice); past that, the start is a finding. Odd states are built in `S`, never in the clone's examples, by one script of the pass's own, started detached with its PID: nothing on a port (any free port); a plain HTTP server (`python -m http.server <port> --bind 127.0.0.1`); a listener that accepts and never answers (a `net.createServer` whose sockets swallow `error`: doctor resets them, and an unhandled reset kills the script and every server in it); an Agent Server with no graph (`/ok` → `{"ok":true}`, `/info` in the real shape, e.g. `{"version":"0.19.3","langgraph_py_version":"1.2.25","flags":{"assistants":true}}`, `POST /assistants/search` → `[]`). Ports from the brief's scratch range (4400–4499).

## 4. The instance

In an empty folder `$S/project`, outside any repository: `gbench`. It returns in under 0.5 s, the instance left running detached (sprint 1 D26), and prints:

```
page http://127.0.0.1:<port>/?t=<token>
instance port <port>
next: gbench doctor
```

`(joined)` ends the `page` line when an instance was already running. The port is one of 47100–47599, not necessarily the first; the record is `$S/home/.graph-bench/instances/<hash>.json` (`folder`, `port`, `secret`, `pid`, `startedAt`: `pid` is the instance's process). Each `gbench` prints a fresh link; a link opens one session, so a script that opens one (the GUI's `frame-shots.mjs`) spends it: run `gbench` again for the next.

## 5. Stop

Only what this run started: `gbench --stop` from `$S/project` (prints `stopped`, `next: gbench`; the record stays, keeping the folder's port); each `langgraph dev` by its PID and child tree (`taskkill /PID <pid> /T /F`; a JS dev server leaves about six processes on Windows, Python an orphaned worker), then its port confirmed free; any scratch server by its PID. Never by name or pattern; never an instance or server this run did not start. **A shakedown's seat keeps all of it up until the run closes.**
