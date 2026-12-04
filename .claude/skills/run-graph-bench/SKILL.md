---
name: run-graph-bench
description: Use whenever graph-bench must run outside its own tests, to judge, walk or demonstrate it: a verifier's pass (verify-graph-bench-cli, verify-graph-bench-gui, their paired walk), a shakedown, the person's check. Builds the binary from a clean clone or a working tree into a scratch folder with its own home, serves the example Agent Servers (from sprint 2 also a scratch copy of one, a server stopped and restarted, another client's runs), starts the instance, and stops only what it started. Not for developing graph-bench (the README) nor for judging it (the verify skills).
---

# Run graph-bench

Everything happens in one scratch folder of the run's own, `S` (`$TEMP/gbv-<stamp>`), never in the person's folders. A second run, even the same day, takes a new `S`: nothing is reused, so the instance, its port and its token start clean. In a paired walk the two verifiers share one `S`, made by the CLI verifier, which runs every step below; the GUI verifier only opens the link.

## 1. Build

The branch the scope names (sprint 1: `sprint-1-grounding`; sprint 2: `sprint-2-see-graph`): a shakedown its working tree (a detached worktree, `git -C <repo> worktree add --detach <path> <sha>`), a verify a clean clone, `gh repo clone Ovich/graph-bench "$S/repo" -- --branch <branch>`. Then the README's commands (US1: `bun install`, `bun test`, `bun run typecheck`, plus `bunx biome check .`). Then the README's build, the one CI runs (`bun run build`, the page then `dist/gbench.exe`), from the checkout's root:

```sh
bun run build
mkdir -p "$S/bin" && cp dist/gbench.exe "$S/bin/gbench.exe"
```

Both take under 5 s; the binary is about 115 MB. A command the README lacks or that fails is a finding, never worked around silently. Every command bounded; none over 2 minutes in the foreground.

## 2. Its own home and shell

`S` is made once, `$TEMP/gbv-<stamp>`, and its Windows form (`C:/Users/…/Temp/gbv-…`) written down for the calls that follow. Set at the head of every shell call (a call starts fresh):

- sh: `S=$(cygpath -u "<S>"); export HOME="$S/home" USERPROFILE="$S/home" NO_COLOR=1 COLUMNS=100 PATH="$S/bin:$PATH"`. **The POSIX form is required**: a `C:/…` entry in `PATH` splits on its colon and `gbench` is not found (exit 127).
- PowerShell: `$S="<S>"; $env:HOME="$S\home"; $env:USERPROFILE="$S\home"; $env:NO_COLOR='1'; $env:COLUMNS='100'; $env:PATH="$S\bin;$env:PATH"`

`GBENCH_ATTACH_AUTHORIZATION` stays unset in these shells unless a check names it (D13's check sets a dummy value of the pass's own, never a real credential).

**The swarm board's CLI reads its store from the real `HOME`**: run every `swarm.mjs` call from `C:/graph-bench` in a shell where `HOME` was not moved (a subshell for the `gbench` calls), else it answers `unknown member`.

List the person's real `~/.graph-bench` before and after (`find "$USERPROFILE/.graph-bench" -exec stat -c '%n %Y %s' {} \;`, run before `HOME` is moved): it must not change. It may already hold a record from a builder's run; only a change during the pass counts.

## 3. The servers (when the scope needs them)

The repository's examples, `examples/js-graph` on port 2024 and `examples/py-graph` on 2025. From sprint 2 each serves two graphs (D29): JS `agent_js` and `review_js`, Python `agent_py` and `review_py`. `review_*` calls no model: `draft` (sleeps `delay_s`) → `approve` (an `interrupt()` asking "Publish this draft?"; `yes` goes on, anything else ends at `done`) → the `publish` subgraph, which fans out with `Send` to `post` once per item of `posts` → `done`; its input defaults are `topic` "graph-bench", `posts` 2, `delay_s` 0. `agent_*` makes one model call, so with no key its run fails (US6's failed run).

Neither port is held before the start (PowerShell: `foreach ($p in 2024,2025) { try { Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction Stop | Out-Null; "port $p held" } catch { "port $p free" } }`): a listener there is someone else's, never stopped; ask. Neither example holds a `.env` (`langgraph.json` names one; a clean clone has none; one in a working tree is never read or copied: serve from a clean clone instead). Install first, bounded: `npx -y yarn@1.22.22 install` in `js-graph` (about 7 s), `uv sync` in `py-graph` (about 3 s). Then each served by its own `langgraph dev --no-browser --port <port>` as the example's README says, from a shell with `ANTHROPIC_API_KEY` removed (the graphs list with no key, sprint 1 D25; a run of `agent_*` then fails as US6 expects), started detached so it outlives the shell call, its PID written to `S`:

```powershell
$env:ANTHROPIC_API_KEY = $null   # this shell only; the servers inherit its environment
$js = Start-Process cmd.exe -ArgumentList '/c','npx @langchain/langgraph-cli dev --no-browser --port 2024' -WorkingDirectory <examples>\js-graph -RedirectStandardOutput "$S\js.out" -RedirectStandardError "$S\js.err" -WindowStyle Hidden -PassThru; $js.Id | Set-Content "$S\js.pid"
$py = Start-Process cmd.exe -ArgumentList '/c','uv run langgraph dev --no-browser --port 2025' -WorkingDirectory <examples>\py-graph -RedirectStandardOutput "$S\py.out" -RedirectStandardError "$S\py.err" -WindowStyle Hidden -PassThru; $py.Id | Set-Content "$S\py.pid"
```

**Ready** when `/ok` answers, each polled on the address it listens on: JS `http://localhost:2024/ok` → `{"ok":true}` (it listens on `::1` only), **Python `http://127.0.0.1:2025/ok`** → `{"ok":true,"services":{…}}` (it listens on `127.0.0.1` only; `localhost` may try `::1` first). `curl` polls it on `127.0.0.1`, but `gbench` names it `http://localhost:2025` (`doctor --url 2025`, `attach 2025`, the records): `localhost` reaches it through its `127.0.0.1` fallback, so that is the host that answered, never a swap. At most 60 s per server, one shell call each (about 6 s in practice); past that, the start is a finding:

```sh
ready() { end=$(( $(date +%s) + 60 )); until curl -s -m 2 "$1/ok" | grep -Eq '"ok": ?true'; do [ "$(date +%s)" -ge "$end" ] && { echo "not ready after 60 s: $1" >&2; return 1; }; sleep 1; done; echo "ready $1"; }
ready http://localhost:2024        # the next call: ready http://127.0.0.1:2025
```

Then each lists its graphs: `curl -s -m 10 -X POST <base>/assistants/search -H 'Content-Type: application/json' -d '{}'` names `agent_js` and `review_js` (on 2025 `agent_py` and `review_py`). A missing one is a finding (D29), never worked around.

**Odd states** are built in `S`, never in the clone's examples, by one script of the pass's own, started detached with its PID: nothing on a port (any free port); a plain HTTP server (`python -m http.server <port> --bind 127.0.0.1`); a listener that accepts and never answers (a `net.createServer` whose sockets swallow `error`: doctor resets them, and an unhandled reset kills the script and every server in it); an Agent Server with no graph (`/ok` → `{"ok":true}`, `/info` in the real shape, e.g. `{"version":"0.19.3","langgraph_py_version":"1.2.25","flags":{"assistants":true}}`, `POST /assistants/search` → `[]`). From sprint 2, for the states no example reaches (D12, D13): **one that needs credentials** (`/info` answers, every other route 401 `{"detail":"Unauthorized"}`, as #1125 found; with `Authorization: Bearer <the pass's dummy>` it answers like the next one); **one that turns unhealthy** (`/ok` 200 until the pass calls its `POST /_unhealthy`, then 500 `{"ok":false}`; `/info` as above; `POST /assistants/search` one assistant of graph `stub_<name>`, `{"assistant_id":"<uuid>","graph_id":"stub_<name>","name":"stub_<name>","config":{},"metadata":{"created_by":"system"}}`; `GET /assistants/<id>/graph` two nodes, `{"nodes":[{"id":"__start__"},{"id":"step"},{"id":"__end__"}],"edges":[{"source":"__start__","target":"step"},{"source":"step","target":"__end__"}]}`; `GET /assistants/<id>/schemas` `{}`; `POST /threads/search` `[]`). Ports from the brief's scratch range (4400–4499).

### Stop and restart a server (US5)

By its own PID only, never by name, pattern, or a port's owner this run did not start (AGENTS.md rule 6). The time of the stop is written down (`Get-Date -Format o`): US5's 5 s count from it.

```powershell
$p = Get-Content "$S\js.pid"; taskkill /PID $p /T /F
$end = (Get-Date).AddSeconds(10)
while ($true) { try { Get-NetTCPConnection -LocalPort 2024 -State Listen -ErrorAction Stop | Out-Null } catch { 'port 2024 free'; break }; if ((Get-Date) -gt $end) { throw 'port 2024 still held 10 s after the stop' }; Start-Sleep -Milliseconds 250 }
```

A JS dev server is a tree of about six processes on Windows: `/T` takes them all. A listener still on the port after the tree kill is an orphan of this run's server only when the port was free before this run started it (checked above): stop that PID by its number and say so in the report; otherwise stop nothing and file it. **Restart**: the start line above again, same folder and port, its output to `js2.out`/`js2.err`, its new PID written over the old, then ready as above.

### Another client (US4, D30)

A plain HTTP call made outside the bench, the way the developer's own app starts a run: `POST /threads`, then `POST /threads/{thread_id}/runs` with `metadata: {started_by: "the developer's app"}`. `assistant_id` takes the `graph_id` (the server's default assistant). The answer is the run (`run_id`, `thread_id`, `status` `pending`): both ids are written down for the walk. On Python `B=http://127.0.0.1:2025`, `G=review_py`; on JS `B=http://localhost:2024`, `G=review_js`.

sh (the body from a file, so the apostrophe needs no escaping):

```sh
B=http://127.0.0.1:2025; G=review_py; mkdir -p "$S/in"
cat > "$S/in/outside-run.json" <<EOF
{"assistant_id": "$G", "input": {"delay_s": 5}, "metadata": {"started_by": "the developer's app"}}
EOF
T=$(curl -s -m 10 -X POST "$B/threads" -H 'Content-Type: application/json' -d '{}' | grep -o '"thread_id": *"[^"]*"' | head -1 | sed -E 's/.*"([^"]*)"$/\1/')
curl -s -m 10 -X POST "$B/threads/$T/runs" -H 'Content-Type: application/json' --data-binary @- < "$S/in/outside-run.json"; echo " thread=$T exit=$?"
```

PowerShell:

```powershell
$B = 'http://127.0.0.1:2025'; $G = 'review_py'
$t = Invoke-RestMethod -Method Post -Uri "$B/threads" -ContentType 'application/json' -Body '{}' -TimeoutSec 10
$body = @{ assistant_id = $G; input = @{ delay_s = 5 }; metadata = @{ started_by = "the developer's app" } } | ConvertTo-Json -Depth 5
Invoke-RestMethod -Method Post -Uri "$B/threads/$($t.thread_id)/runs" -ContentType 'application/json' -Body $body -TimeoutSec 10
```

The run never goes through `gbench`: the bench must find it on its own (D19). Without `metadata` the bench names the starter from the `user-agent` it finds, else "unknown" (curl's is neither an SDK's nor a browser's).

### A scratch copy of the JS example (US5's stale structure)

Never the clone's example. The copy takes the checkout's tracked files only (no `node_modules`, no `.langgraph_api/`):

```sh
mkdir -p "$S/js-copy" && git -C <checkout> archive HEAD examples/js-graph | tar -x -C "$S/js-copy" --strip-components=2
```

In the copy, `review_js`'s node `done` becomes `finish` wherever the review graph's folder names it as a string (the node, its edges, a conditional's targets), found from the file `langgraph.json` maps `review_js` to:

```sh
cd "$S/js-copy"; d=$(dirname "$(node -p "require('./langgraph.json').graphs.review_js.split(':')[0]")")
grep -rlE "[\"']done[\"']" "$d" | xargs sed -i -E "s/([\"'])done\1/\1finish\1/g"
grep -rnE "[\"']done[\"']" "$d"; grep -rn finish "$d" | head     # no done left; finish where it was
```

A name the substitution does not reach (built from a constant) is renamed by hand in the copy, and said in the report. Then install (`npx -y yarn@1.22.22 install` in the copy, about 7 s) and serve it as JS is served, on a free port `P` of the scratch range (e.g. 4424), from `$S\js-copy`, its output to `copy.out`/`copy.err`, its PID in `$S\copy.pid`, ready at `http://localhost:<P>/ok`. Its structure is checked before the walk uses it: `POST /assistants/search` with `{"graph_id": "review_js"}` gives the assistant, and `GET /assistants/<assistant_id>/graph?xray=1` names `finish` and no `done`. The copy serves `agent_js` too: attached from 2024 already, it is never attached from the copy, and doctor names it on the copy's line, "also serves agent_js (attached from http://localhost:2024)" (D1). The copy is stopped by its PID once `review_js` is re-pointed back to 2024.

## 4. The instance

In an empty folder `$S/project`, outside any repository: `gbench`. It returns in under 0.5 s, the instance left running detached (sprint 1 D26), and prints:

```
page http://127.0.0.1:<port>/?t=<token>
instance port <port>
next: gbench doctor
```

`(joined)` ends the `page` line when an instance was already running. The port is one of 47100–47599, not necessarily the first; the record is `$S/home/.graph-bench/instances/<hash>.json` (`folder`, `port`, `secret`, `pid`, `startedAt`: `pid` is the instance's process). Each `gbench` prints a fresh link; a link opens one session, so a script that opens one (the GUI's `frame-shots.mjs`) spends it: run `gbench` again for the next.

From sprint 2 (D11, D23): after the link the bare `gbench [<url>]` briefs (the graphs and their state, runs other clients started and threads interrupted since the last brief, what can't be reached; `next:` the first fix), and at the instance's start it tries each graph's known URL, none known: `localhost:2024`. **So a JS example up on 2024 is attached by the first bare `gbench`**: a step that must see nothing attached runs before the servers start. Every verb but `doctor` and `--stop` starts the instance when none runs and says so in one line (`bench started on 127.0.0.1:<port>; the page: gbench`). The records are `$S/home/.graph-bench/projects/<records-id>/records.sqlite` (folder 0700, file 0600, WAL; D10), one per folder: their modes are checked, their content read only through the verbs.

## 5. Inputs as files (D15)

JSON never goes inline on a `gbench` line: Windows PowerShell 5.1 strips its inner double quotes on the way to a native program. Each input is written once under `$S/in/`, with no BOM, and passed with `--input-file` or `--value-file` (stdin `-` where a check names it):

```sh
mkdir -p "$S/in"
printf '%s\n' '{"delay_s": 20}' > "$S/in/delay20.json"
printf '%s\n' '{"messages": [{"role": "user", "content": "Count the words of: the bench sees the graph"}]}' > "$S/in/agent-message.json"
printf '%s\n' '"yes"' > "$S/in/yes.json"
```

PowerShell writes the same with no BOM in 5.1 and 7: `[IO.File]::WriteAllText("$S\in\delay20.json", '{"delay_s": 20}')`. (5.1's `Set-Content -Encoding utf8` adds a BOM and its `Out-File` writes UTF-16: an agent's file may carry either, and how `gbench` reads it is the CLI verifier's check.) Passed as `--input-file "$S/in/delay20.json"` in sh (Git Bash converts the POSIX path for the native binary, `@` forms included) and `--input-file "$S\in\delay20.json"` in PowerShell.

## 6. Stop

Only what this run started: `gbench --stop` from `$S/project` (prints `stopped`, `next: gbench`; the record stays, keeping the folder's port); each `langgraph dev` and the scratch copy by its PID and child tree (`taskkill /PID <pid> /T /F`, as in §3), then its port confirmed free; any scratch server by its PID. Never by name or pattern; never an instance or server this run did not start. **A shakedown's seat keeps all of it up until the run closes.**
