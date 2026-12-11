---
name: run-graph-bench
description: Use whenever graph-bench must run outside its own tests, to judge, walk or demonstrate it: a verifier's pass (verify-graph-bench-cli, verify-graph-bench-gui, their paired walk), a shakedown, the person's check. Builds the binary from a clean clone or a working tree into a scratch folder with its own home, serves the example Agent Servers (from sprint 2 also a scratch copy of one, a server stopped and restarted, another client's runs; from sprint 3 against the examples' own stand-in for Anthropic, slowed so calls are seen answering, with the refused call, an outside run on `agent_py` and the 152-call run; from sprint 4 with the stand-in's cache, each story on a topic of its own, its second run within a minute, the `five markers` and `mixed ttl` messages; from sprint 5 the bench's own client pointed at the stand-in with the placeholder key through a tap of the pass's own that keeps each send's bytes, a lab's folder under the walk's home, its files edited as raw bytes, and the stand-in's capture read for a request's tools; from sprint 6 a mandate file per story, the person's words given verbatim to `--agreed` and `--answer`, a peer played by the CLI verifier with `--by`, the page's Pause pressed by the GUI verifier, and waits on the person run in the background), starts the instance, and stops only what it started. Not for developing graph-bench (the README) nor for judging it (the verify skills).
---

# Run graph-bench

Everything happens in one scratch folder of the run's own, `S` (`$TEMP/gbv-<stamp>`), never in the person's folders. A second run, even the same day, takes a new `S`: nothing is reused, so the instance and its port start clean. In a paired walk the two verifiers share one `S`, made by the CLI verifier, which runs every step below; the GUI verifier only opens the page.

## 1. Build

The branch the scope names (sprint 1: `sprint-1-grounding`; sprint 2: `sprint-2-see-graph`; sprint 3: `sprint-3-calls`; sprint 4: `sprint-4-cost-cache`; sprint 5: `sprint-5-call-labs`; sprint 6: `sprint-6-experiments`): a shakedown its working tree (a detached worktree, `git -C <repo> worktree add --detach <path> <sha>`), a verify a clean clone, `gh repo clone Ovich/graph-bench "$S/repo" -- --branch <branch>`. Then the README's commands (US1: `bun install`, `bun test`, `bun run typecheck`, plus `bunx biome check .`). Then the README's build, the one CI runs (`bun run build`, the page then `dist/gbench.exe`), from the checkout's root:

```sh
bun run build
mkdir -p "$S/bin" && cp dist/gbench.exe "$S/bin/gbench.exe"
```

Both take under 5 s; the binary is about 115 MB. A command the README lacks or that fails is a finding, never worked around silently. Every command bounded; none over 2 minutes in the foreground.

## 2. Its own home and shell

`S` is made once, `$TEMP/gbv-<stamp>`, and its Windows form (`C:/Users/…/Temp/gbv-…`) written down for the calls that follow. **The bench's records go to the one test home, `G`**: the person's `~/.graph-bench-test` (Windows form `C:/Users/<you>/.graph-bench-test`), written down once before `HOME` is moved, set as `GBENCH_HOME` so every pass, verifier and builder check keeps its projects there and never in the person's `~/.graph-bench` (AGENTS.md rule 0e). `GBENCH_NO_HUB=1` keeps the person's index on 4174 untouched. Set at the head of every shell call (a call starts fresh):

- sh: `S=$(cygpath -u "<S>"); G=$(cygpath -u "<G>"); export HOME="$S/home" USERPROFILE="$S/home" GBENCH_HOME="$G" GBENCH_NO_HUB=1 NO_COLOR=1 COLUMNS=100 PATH="$S/bin:$PATH"`. **The POSIX form is required**: a `C:/…` entry in `PATH` splits on its colon and `gbench` is not found (exit 127).
- PowerShell 5.1 (PowerShell 7 is not installed on this machine, so a `next:` line is run in 5.1 and sh only; a 7-only check is not reached, and said so): `$S="<S>"; $G="<G>"; $env:HOME="$S\home"; $env:USERPROFILE="$S\home"; $env:GBENCH_HOME=$G; $env:GBENCH_NO_HUB='1'; $env:NO_COLOR='1'; $env:COLUMNS='100'; $env:PATH="$S\bin;$env:PATH"`

**From sprint 5 the head also points the bench's own client at the stand-in, with the placeholder key** (sprint 5 plan, aiview #1147, D10): each `resend` carries `GBENCH_ANTHROPIC_BASE_URL` and `GBENCH_ANTHROPIC_API_KEY` from the shell that runs the send (key-per-send#1251; the instance holds none) (experience-fixes#D25: never the standard `ANTHROPIC_*`, which Claude Code itself takes from the agent's shell in place of the person's subscription), so every head sets both, and every instance a step starts, from W1 on, sends to the stand-in through the pass's tap (§3) and nowhere else:

- sh: `export GBENCH_ANTHROPIC_BASE_URL="http://127.0.0.1:<T>" GBENCH_ANTHROPIC_API_KEY=stub-not-a-key`
- PowerShell: `$env:GBENCH_ANTHROPIC_BASE_URL="http://127.0.0.1:<T>"; $env:GBENCH_ANTHROPIC_API_KEY='stub-not-a-key'`

**`ANTHROPIC_*` is never set in the agent's own shell** (no `export`, no `$env:`): the example servers get the standard names on their own process only (§3).

`<T>` is the tap's port, `<P>` the stand-in's, both chosen and checked free when `S` is made (e.g. 4402 and 4401), before W1: the variable only names an address, so an instance started before the tap listens is fine until it sends. A real key in the shell is replaced by the placeholder, never read or printed; the placeholder is no key (AGENTS.md rule 7). A pass that runs no tap (the person's check, D33) puts `<P>` there and says the byte and order checks unreached.

`GBENCH_ATTACH_AUTHORIZATION` stays unset in these shells unless a check names it (D13's check sets a dummy value of the pass's own, never a real credential).

**The swarm board's CLI reads its store from the real `HOME`**: run every `swarm.mjs` call from `C:/graph-bench` in a shell where `HOME` was not moved (a subshell for the `gbench` calls), else it answers `unknown member`.

List the person's real `~/.graph-bench` before and after (`find "$USERPROFILE/.graph-bench" -exec stat -c '%n %Y %s' {} \;`, run before `HOME` is moved): it must not change. It may already hold a record from a builder's run; only a change during the pass counts.

## 3. The servers (when the scope needs them)

The repository's examples, `examples/js-graph` on port 2024 and `examples/py-graph` on 2025. From sprint 2 each serves two graphs (D29): JS `agent_js` and `review_js`, Python `agent_py` and `review_py`. `review_*` calls no model: `draft` (sleeps `delay_s`) → `approve` (an `interrupt()` asking "Publish this draft?"; `yes` goes on, anything else ends at `done`) → the `publish` subgraph, which fans out with `Send` to `post` once per item of `posts` → `done`; its input defaults are `topic` "graph-bench", `posts` 2, `delay_s` 0. `agent_*` makes one model call, so with no key its run fails (sprint 2's US6 failed run).

**From sprint 3 each serves three graphs, against the examples' own stand-in for Anthropic** (sprint 3 plan, aiview #1139, D24, D25), never with no key and never with a real one: JS `agent_js`, `research_js`, `review_js`; Python `agent_py`, `research_py`, `review_py`. From the state plan each also serves `nested_js` / `nested_py`, a pure-function fixture with a subgraph, for the state views.

- `agent_*`: `callModel` (Python `call_model`; model `claude-haiku-5-5`, `max_tokens` 512, the tool `word_count` bound) → `tools` (`word_count`) → the model again → end: **two model calls and one tool**, `success`. A user text holding `refuse this call` is refused by the stand-in (400 `invalid_request_error`): the first call fails and the run ends `error` (sprint 3 US5).
- `research_*`: input `{"topic": <string>, "fanout": <number>}` with defaults (`fanout` 2); `plan` (one call; Python's unstreamed, so its first token reads `—`, D16) → `fanout` `Send`s to `research`, a compiled subgraph of one node `think` (one call each, in parallel, each writing one custom event `{"researching": …}` placed at `research`) → `write` (one call, its system prompt marked `cache_control`) → end. `'@example'` gives **four model calls and two custom events**; `fanout` 150 gives **152 calls**, the 100+ calls state (PD71).
- `review_*` as sprint 2: no model call.

**From sprint 4** (sprint 4 plan, aiview #1143, D9), the same graphs, grown: `research_*`'s `plan` (a 1 h marker; Python's unstreamed), `think` (one system prompt shared by both calls, 5 min) and `write` (5 min) each carry a long system prompt of their own (at least 10,000 characters), marked, holding the run's topic and the example's language; `agent_*` marks five blocks when the user's text holds `five markers`, and a 5 min block then a 1 h one when it holds `mixed ttl` (the stand-in refuses both, below). Against the stand-in's cache a `research_*` run on a cold topic writes on all four calls, its second `think` a parallel double write; the same topic again within the entries' lifetime reads on all four.

**From sprint 5** (sprint 5 plan, aiview #1147, D10, D28), the same graphs and the same stand-in, grown: its capture also keeps each request's `tools` as sent (D28: the walk fills a lab's `tools.json` from it, US3, *Reading the capture* below), and its `input_tokens` keeps G4's count (each block's content, `cache_control` stripped, a string content as one text block, over `tools`, `system` and `messages`, characters ÷ 4), so a call and its lab's send count alike when their bodies match and differ by the missing tools when not; it answers an ask's appended turns like any request. **The bench becomes a client of the stand-in**: `gbench resend` sends a lab's body from the instance's own process to its `GBENCH_ANTHROPIC_BASE_URL` (D10, experience-fixes#D25), which §2's head sets to the pass's tap, forwarding to the stand-in (*The tap*, below).

A sprint 1 or 2 pass serves its own branch's examples with no key, as below without the stand-in's lines.

Neither port is held before the start (PowerShell: `foreach ($p in 2024,2025) { try { Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction Stop | Out-Null; "port $p held" } catch { "port $p free" } }`; from sprint 3 the stand-in's port too): a listener there is someone else's, never stopped; ask. Neither example holds a `.env` (`langgraph.json` names one; a clean clone has none; one in a working tree is never read or copied: serve from a clean clone instead). Install first, bounded: `npx -y yarn@1.22.22 install` in `js-graph` (about 7 s), `uv sync` in `py-graph` (about 3 s). From sprint 3 the stand-in starts next (*The stand-in for Anthropic*, below), from sprint 5 the tap after it (*The tap*; its port checked free as 2024 and 2025 are). Then each example served by its own `langgraph dev --no-browser --port <port>` as the example's README says, started detached so it outlives the shell call, its PID written to `S`, from one PowerShell call, each server's environment set by `cmd /c` on its own process alone (`set …&& `), never in the agent's shell (experience-fixes#D25):

```powershell
# sprint 1-2: no key (the graphs list with no key, sprint 1 D25; a run of agent_* then fails, sprint 2 US6)
$K = 'set ANTHROPIC_API_KEY=&& set LANGSMITH_TRACING=false&& '
# from sprint 3, in its place: the stand-in's address and the examples' placeholder (D24), on the servers' process only
$P = 4401                                   # the stand-in's port (below); ANTHROPIC_API_URL is Python's
$K = "set ANTHROPIC_BASE_URL=http://127.0.0.1:$P&& set ANTHROPIC_API_URL=http://127.0.0.1:$P&& set ANTHROPIC_API_KEY=stub-not-a-key&& set LANGSMITH_TRACING=false&& "
# the placeholder is not a key (AGENTS.md rule 7); LANGSMITH_TRACING false: no trace leaves the machine
# then, either way:
$js = Start-Process cmd.exe -ArgumentList '/c',"${K}npx @langchain/langgraph-cli dev --no-browser --port 2024" -WorkingDirectory <examples>\js-graph -RedirectStandardOutput "$S\js.out" -RedirectStandardError "$S\js.err" -WindowStyle Hidden -PassThru; $js.Id | Set-Content "$S\js.pid"
$py = Start-Process cmd.exe -ArgumentList '/c',"${K}uv run langgraph dev --no-browser --no-reload --port 2025" -WorkingDirectory <examples>\py-graph -RedirectStandardOutput "$S\py.out" -RedirectStandardError "$S\py.err" -WindowStyle Hidden -PassThru; $py.Id | Set-Content "$S\py.pid"
# --no-reload on Windows: a reload of a served file kills the Python server (gRPC not ready)
```

Every later start of an example (sprint 2 US5's restart, the scratch copy) sets the same `$K` in its own call first and prefixes it the same way. In sh the same holds on the command alone: `env ANTHROPIC_BASE_URL=… ANTHROPIC_API_URL=… ANTHROPIC_API_KEY=stub-not-a-key LANGSMITH_TRACING=false <command>`, never `export`.

**Ready** when `/ok` answers, each polled on the address it listens on: JS `http://localhost:2024/ok` → `{"ok":true}` (it listens on `::1` only), **Python `http://127.0.0.1:2025/ok`** → `{"ok":true,"services":{…}}` (it listens on `127.0.0.1` only; `localhost` may try `::1` first). `curl` polls it on `127.0.0.1`, but `gbench` names it `http://localhost:2025` (`doctor --url 2025`, `attach 2025`, the records): `localhost` reaches it through its `127.0.0.1` fallback, so that is the host that answered, never a swap. At most 60 s per server, one shell call each (about 6 s in practice); past that, the start is a finding:

```sh
ready() { end=$(( $(date +%s) + 60 )); until curl -s -m 2 "$1/ok" | grep -Eq '"ok": ?true'; do [ "$(date +%s)" -ge "$end" ] && { echo "not ready after 60 s: $1" >&2; return 1; }; sleep 1; done; echo "ready $1"; }
ready http://localhost:2024        # the next call: ready http://127.0.0.1:2025
```

Then each lists its graphs: `curl -s -m 10 -X POST <base>/assistants/search -H 'Content-Type: application/json' -d '{}'` names `agent_js` and `review_js` (on 2025 `agent_py` and `review_py`), from sprint 3 `research_js` (`research_py`) too. A missing one is a finding (sprint 2 D29, sprint 3 D25), never worked around.

**Odd states** are built in `S`, never in the clone's examples, by one script of the pass's own, started detached with its PID: nothing on a port (any free port); a plain HTTP server (`python -m http.server <port> --bind 127.0.0.1`); a listener that accepts and never answers (a `net.createServer` whose sockets swallow `error`: doctor resets them, and an unhandled reset kills the script and every server in it); an Agent Server with no graph (`/ok` → `{"ok":true}`, `/info` in the real shape, e.g. `{"version":"0.19.3","langgraph_py_version":"1.2.25","flags":{"assistants":true}}`, `POST /assistants/search` → `[]`). From sprint 2, for the states no example reaches (D12, D13): **one that needs credentials** (`/info` answers, every other route 401 `{"detail":"Unauthorized"}`, as #1125 found; with `Authorization: Bearer <the pass's dummy>` it answers like the next one); **one that turns unhealthy** (`/ok` 200 until the pass calls its `POST /_unhealthy`, then 500 `{"ok":false}`; `/info` as above; `POST /assistants/search` one assistant of graph `stub_<name>`, `{"assistant_id":"<uuid>","graph_id":"stub_<name>","name":"stub_<name>","config":{},"metadata":{"created_by":"system"}}`; `GET /assistants/<id>/graph` two nodes, `{"nodes":[{"id":"__start__"},{"id":"step"},{"id":"__end__"}],"edges":[{"source":"__start__","target":"step"},{"source":"step","target":"__end__"}]}`; `GET /assistants/<id>/schemas` `{}`; `POST /threads/search` `[]`). Ports from the brief's scratch range (4400–4499).

### The stand-in for Anthropic (from sprint 3, D24; its cache from sprint 4, D9)

`examples/anthropic-stub/` in the checkout: one file, no dependency, run with `node` (or `bun`). The bench never knows it: it is the examples' (PD85). **Its command line**, as its README and its header write it (sprint 4 D28, #1138 #29), run from the checkout's root:

```
node examples/anthropic-stub/anthropic-stub.mjs <port> [capture-dir]
```

Ready when its stdout prints `anthropic stand-in listening on 127.0.0.1:<port>`. The capture folder is optional; the pass gives `$S\stub`, so each request is one line of `$S/stub/calls.jsonl` (its model, `stream`, `max_tokens` and markers; the key only `present` or `absent`, never a value). The README and the header are read before it starts: a stand-in that takes other arguments or prints another ready line is started as it says, and this section fixed in the same run.

What it answers, in this order (D24; sprint 4's refusals from D9): a user text holding `refuse this call` → 400 `invalid_request_error`; from sprint 4, five `cache_control` blocks → 400 with the API's words, "A maximum of 4 blocks with cache_control may be provided. Found 5.", and a `ttl: "1h"` marker after a 5 min one → 400 with the API's words, "<path>: a ttl='1h' cache_control block must not come after a ttl='5m' cache_control block. Note that blocks are processed in the following order: `tools`, `system`, `messages`." (#1113 T3, T5); a request carrying tools whose last message is a user's text → `tool_use` of the first tool, input `{"text": <that text>}`; otherwise a short text answer. Streamed when the request asks; `stop_reason` `tool_use` or `end_turn`; usage as the real API sends it on the wire (`input_tokens` above 0; in sprint 3 a 1,200-token write whenever the request carries `cache_control`; from sprint 4 its cache, below, with `message_start`'s and `message_delta`'s usage as the real API's).

**Its cache** (from sprint 4, D9, D30):

- A marked prefix (the request's blocks in `tools`, `system`, `messages` order up to each `cache_control`) is **written** when no live entry holds it and **read** when one does: `cache_creation_input_tokens` with its split (`cache_creation.ephemeral_5m_input_tokens`, `ephemeral_1h_input_tokens`), or `cache_read_input_tokens`.
- It **holds `message_start` for `STUB_FIRST_MS`** (the real API's time to first token), and an entry becomes readable only at its writer's `message_start`: two calls sent within that time both write, the parallel double write (#1113 T1). At the walk's 3000 ms, `research_*`'s two `think` calls always do.
- An entry lives **5 min, or 1 h** for a `ttl: "1h"` marker, counted from each send that carried it.
- A prefix below **`STUB_CACHE_MIN`** tokens (characters ÷ 4) is not cached. Unset, its default is the price table's `cache_min_tokens` for `claude-haiku-5-5`, copied into the stand-in: 512 (Anthropic's prompt caching docs). The walk leaves it unset; only a check that names it sets it.
- **It lives in its process: a restart empties it.** Never restart it between a story's two runs; a topic run before a restart reads cold after it.
- **`POST /_stub/reset` empties it, for a person's hand only** (D9, D22): when the person asks to see a story start cold again on its own topic, `curl -s -m 5 -X POST "http://127.0.0.1:$P/_stub/reset"`. The walk and the checks never call it: they isolate by topic.

**A topic of its own per story** (D9): two runs share a prefix only on the same topic and the same language, so each story of the walk, and each check that judges a cache outcome, starts cold on a topic file of its own (§5, `topic-us1.json`…), never `'@example'`: its topic `graph-bench` is sprint 3's steps', and after a run `'@example'` is the graph's newest input (sprint 2 D16; after W51 the 152-call run's).

**The second run within a minute** (D30): the only way to see reads. A story's second run starts within a minute of its first's end, on the same topic file, the stand-in not restarted between (the entries' 5 min lifetime, with margin): its calls read what the first wrote.

**Its pace**, set when it starts: `STUB_FIRST_MS` before the first token (from sprint 4 also the hold before `message_start`, the double-write window), `STUB_TOKEN_MS` between tokens; a call takes about `FIRST + 6 × TOKEN` ms. **The walk's pace is slowed, `3000` and `300`: about 5 s a call**, so the page shows each call answering before it fills (sprint 3 US3); CI's is `800`/`80` (D26). A check that needs it faster stops it by its PID and starts it again on the same port with other values: the examples keep its address and are never restarted for it. From sprint 4 that restart empties its cache: only between stories, never inside one.

Its port: a free one of the scratch range (4400–4499), checked free as 2024 and 2025 are, never reused for an odd state; e.g. 4401. Started detached, its PID in `S`, from `<checkout>` (the clone's root):

```powershell
$P = 4401; New-Item -ItemType Directory -Force "$S\stub" | Out-Null
$env:STUB_FIRST_MS = '3000'; $env:STUB_TOKEN_MS = '300'    # the walk's pace
$env:STUB_CACHE_MIN = $null                                 # from sprint 4: its default (D9), unless a check names a value
$stub = Start-Process node -ArgumentList 'examples/anthropic-stub/anthropic-stub.mjs',$P,"$S\stub" -WorkingDirectory <checkout> -RedirectStandardOutput "$S\stub.out" -RedirectStandardError "$S\stub.err" -WindowStyle Hidden -PassThru; $stub.Id | Set-Content "$S\stub.pid"
$end = (Get-Date).AddSeconds(10)
while (-not ((Test-Path "$S\stub.out") -and (Select-String -Quiet -SimpleMatch -Path "$S\stub.out" -Pattern "anthropic stand-in listening on 127.0.0.1:$P"))) { if ((Get-Date) -gt $end) { throw "stand-in not ready on $P after 10 s: see $S\stub.err" }; Start-Sleep -Milliseconds 250 }
"stand-in on $P"
```

Then bounded requests of the pass's own, so the walk's answers are known to be the stand-in's (each logged as one request; about 5 s each at the walk's pace):

```sh
P=4401; M="http://127.0.0.1:$P/v1/messages"
curl -s -m 15 -X POST "$M" -H 'content-type: application/json' -d '{"model": "claude-haiku-5-5", "max_tokens": 16, "messages": [{"role": "user", "content": "ping"}]}'; echo " exit=$?"              # a message, "usage" with input_tokens above 0
curl -s -m 15 -o /dev/null -w '%{http_code}\n' -X POST "$M" -H 'content-type: application/json' -d '{"model": "claude-haiku-5-5", "max_tokens": 16, "messages": [{"role": "user", "content": "refuse this call"}]}'   # 400
```

From sprint 4 its cache too, one shell call (about 30 s at the walk's pace), each request on a system text of the pass's own (the stamp in it, 40,000 characters: above any minimum), so none shares a prefix with the walk:

```sh
P=4401; M="http://127.0.0.1:$P/v1/messages"; st=<the pass's stamp, the end of S>
body() { node -e "const [f,s,k]=process.argv.slice(1);const t=(n,ttl)=>({type:'text',text:(n+' '+s+' ').repeat(4000).slice(0,40000),cache_control:ttl?{type:'ephemeral',ttl}:{type:'ephemeral'}});const sys=k==='five'?[1,2,3,4,5].map((i)=>t('block'+i)):k==='mixed'?[t('first'),t('second','1h')]:[t(k)];require('fs').writeFileSync(f,JSON.stringify({model:'claude-haiku-5-5',max_tokens:16,system:sys,messages:[{role:'user',content:'ping'}]}))" "$S/in/stub-$1.json" "$st" "$1"; }
use() { grep -oE '"cache_(creation|read)_input_tokens": *[0-9]+' "$1" | tr '\n' ' '; echo; }
mkdir -p "$S/in"; body seq; body par; body five; body mixed
for i in 1 2; do curl -s -m 15 -X POST "$M" -H 'content-type: application/json' --data-binary @- < "$S/in/stub-seq.json" > "$S/stub-seq-$i.out"; use "$S/stub-seq-$i.out"; done   # 1: creation about 10,000, read 0; 2 (sent once 1 ended): read about 10,000, creation 0
for i in 1 2; do curl -s -m 15 -X POST "$M" -H 'content-type: application/json' --data-binary @- < "$S/in/stub-par.json" > "$S/stub-par-$i.out" & done; wait; use "$S/stub-par-1.out"; use "$S/stub-par-2.out"   # both creation about 10,000: sent together, both write
curl -s -m 15 -X POST "$M" -H 'content-type: application/json' --data-binary @- < "$S/in/stub-five.json"; echo    # 400, "A maximum of 4 blocks with cache_control may be provided. Found 5."
curl -s -m 15 -X POST "$M" -H 'content-type: application/json' --data-binary @- < "$S/in/stub-mixed.json"; echo   # 400, "system.1.cache_control.ttl: a ttl='1h' cache_control block must not come after a ttl='5m' cache_control block. …"
```

Each `curl` is bounded by `-m 15`, so the `wait` on the two parallel ones is too. Not as written (no answer, a 200 to a refusal, usage 0, a second sequential call that writes again, two parallel calls of which one reads, other words than the API's): a finding against D24 (from sprint 4 D9), filed before the walk, which then judges no model call (from sprint 4 no cache outcome either).

### The tap (from sprint 5, D10)

`scripts/body-tap.mjs` (this skill's own, one file, no dependency; its header says it all): a pass-through on 127.0.0.1:`<T>` that forwards each request untouched to the stand-in on `<P>` and streams its answer back as it comes, keeping each request's body bytes as `$S/tap/<n>.body` and one line of `$S/tap/sends.jsonl`: `n`, `at` (arrived), `firstByteAt` (the answer's first bytes: the stand-in holds `message_start` `STUB_FIRST_MS`), `endedAt`, `path`, `status`, `version` (the `anthropic-version` header), `beta` (`anthropic-beta`, or null), `key` (`placeholder`, `absent` or `other`: never a value; `other` is filed at once, a blocker), `auth`, `bytes`, `sha256`, `file`. It is the pass's eyes on what the bench sends (the byte check, the send order, the version, the key), never the bench's, which knows only `GBENCH_ANTHROPIC_BASE_URL`; the examples keep calling the stand-in directly. Started right after the stand-in, detached, its PID in `S`, from `<checkout>`:

```powershell
$T = 4402; $P = 4401; New-Item -ItemType Directory -Force "$S\tap" | Out-Null
$tap = Start-Process node -ArgumentList '.claude/skills/run-graph-bench/scripts/body-tap.mjs',$T,$P,"$S\tap" -WorkingDirectory <checkout> -RedirectStandardOutput "$S\tap.out" -RedirectStandardError "$S\tap.err" -WindowStyle Hidden -PassThru; $tap.Id | Set-Content "$S\tap.pid"
$end = (Get-Date).AddSeconds(10)
while (-not ((Test-Path "$S\tap.out") -and (Select-String -Quiet -SimpleMatch -Path "$S\tap.out" -Pattern "body tap on 127.0.0.1:$T"))) { if ((Get-Date) -gt $end) { throw "tap not ready on $T after 10 s: see $S\tap.err" }; Start-Sleep -Milliseconds 250 }
"tap on $T"
```

Then one request of the pass's own through it (about 5 s at the walk's pace): the stand-in's answer, and a line with `status` 200 and `key` `absent` (curl sends none). Not so: a finding against this skill, fixed before the walk.

```sh
T=4402; curl -s -m 15 -X POST "http://127.0.0.1:$T/v1/messages" -H 'content-type: application/json' -d '{"model": "claude-haiku-5-5", "max_tokens": 16, "messages": [{"role": "user", "content": "ping"}]}'; echo " exit=$?"; tail -n 1 "$S/tap/sends.jsonl"
```

**What a send was** (D3, D10, D32): a `resend` of `n` tries adds `n` lines (an ask one); `tail -n <n> "$S/tap/sends.jsonl"` (PowerShell `Get-Content "$S\tap\sends.jsonl" -Tail <n>`). Each body against the body it should be, `TAP="<checkout>/.claude/skills/run-graph-bench/scripts/body-tap.mjs"`:

```sh
node "$TAP" diff "$S/tap/<n>.body" "$L/.lab/recorded.body"            # an unchanged lab: {"same":true,"streamAt1":true,…}
node "$TAP" diff "$S/tap/<n>.body" "$L/.lab/variants/<parent>.body"   # a changed variant against its parent's body: one region per changed file
```

`streamAt1`: `"stream":true,` right after the opening `{` (D10), taken out before the compare. A changed variant's `baseRegion` (offsets in the parent's body) lies inside the changed file's span as `$L/.lab/index.json` gives it (its offsets read as the index writes them, said in the report), and the sent region is that file's text as the parent encodes it (a JSON string's escapes; a fill an insertion at its key; an ask's turns an insertion after the last message). The send order (D17): tries 2 to `n` `at` after try 1's `firstByteAt`, within a second of each other.

### Reading the capture (from sprint 5, D28)

`$S/stub/calls.jsonl` is one line per request in arrival order, the examples' and the tap's alike. A run's requests are the lines it added: count before it starts, `c0=$(wc -l < "$S/stub/calls.jsonl")`; its first call is line `c0+1`. That call's `tools`, as sent, into a file of the pass's own (compact, the capture's own values):

```sh
MSYS_NO_PATHCONV=1 node -e "const fs=require('fs');const [f,k,o]=process.argv.slice(1);const t=JSON.parse(fs.readFileSync(f,'utf8').split('\n')[Number(k)-1]).tools;if(!Array.isArray(t)){console.error('line '+k+' has no tools');process.exit(2)}fs.writeFileSync(o,JSON.stringify(t));console.log(t.length+' tools, '+JSON.stringify(t).length+' chars')" "$(cygpath -w "$S/stub/calls.jsonl")" $((c0+1)) "$(cygpath -w "$S/saved/tools-0001.json")"
```

The field is `tools`, as D28 names it; the stand-in's header names it otherwise: as it says, and this section fixed in the same run. Read in sh only: PowerShell 5.1's `ConvertTo-Json` unwraps a one-item array and escapes `<`, `>` and `'`.

### Stop and restart a server (US5)

By its own PID only, never by name, pattern, or a port's owner this run did not start (AGENTS.md rule 6). The time of the stop is written down (`Get-Date -Format o`): US5's 5 s count from it.

```powershell
$p = Get-Content "$S\js.pid"; taskkill /PID $p /T /F
$end = (Get-Date).AddSeconds(10)
while ($true) { try { Get-NetTCPConnection -LocalPort 2024 -State Listen -ErrorAction Stop | Out-Null } catch { 'port 2024 free'; break }; if ((Get-Date) -gt $end) { throw 'port 2024 still held 10 s after the stop' }; Start-Sleep -Milliseconds 250 }
```

A JS dev server is a tree of about six processes on Windows: `/T` takes them all. A listener still on the port after the tree kill is an orphan of this run's server only when the port was free before this run started it (checked above): stop that PID by its number and say so in the report; otherwise stop nothing and file it. **Restart**: the start line above again, its environment lines first (from sprint 3 the stand-in's; the stand-in itself keeps running, its cache with it), same folder and port, its output to `js2.out`/`js2.err`, its new PID written over the old, then ready as above.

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

**From sprint 3, on `agent_py`** (sprint 3 US4; on `agent_js` the same with `B=http://localhost:2024`, `G=agent_js`): the body carries one user message, so the stand-in answers its two calls, and the run is waited on to its end, at most 60 s (about 10 s at the walk's pace): its calls are read from its state once it has ended (D18). sh:

```sh
B=http://127.0.0.1:2025; G=agent_py; mkdir -p "$S/in"
cat > "$S/in/outside-agent.json" <<EOF
{"assistant_id": "$G", "input": {"messages": [{"role": "user", "content": "Count the words of: the quick brown fox"}]}, "metadata": {"started_by": "the developer's app"}}
EOF
T=$(curl -s -m 10 -X POST "$B/threads" -H 'Content-Type: application/json' -d '{}' | grep -o '"thread_id": *"[^"]*"' | head -1 | sed -E 's/.*"([^"]*)"$/\1/')
curl -s -m 10 -X POST "$B/threads/$T/runs" -H 'Content-Type: application/json' --data-binary @- < "$S/in/outside-agent.json" > "$S/outside.out"; cat "$S/outside.out"; echo
R=$(grep -o '"run_id": *"[^"]*"' "$S/outside.out" | head -1 | sed -E 's/.*"([^"]*)"$/\1/'); echo "thread=$T run=$R"
end=$(( $(date +%s) + 60 )); until s=$(curl -s -m 5 "$B/threads/$T/runs/$R" | grep -o '"status": *"[^"]*"' | head -1); echo "$s" | grep -Eq '"(success|error|interrupted|timeout)"'; do [ "$(date +%s)" -ge "$end" ] && { echo "not ended after 60 s: $s" >&2; break; }; sleep 1; done; echo "ended $s"
```

PowerShell:

```powershell
$B = 'http://127.0.0.1:2025'; $G = 'agent_py'
$t = Invoke-RestMethod -Method Post -Uri "$B/threads" -ContentType 'application/json' -Body '{}' -TimeoutSec 10
$body = @{ assistant_id = $G; input = @{ messages = @(@{ role = 'user'; content = 'Count the words of: the quick brown fox' }) }; metadata = @{ started_by = "the developer's app" } } | ConvertTo-Json -Depth 6
$r = Invoke-RestMethod -Method Post -Uri "$B/threads/$($t.thread_id)/runs" -ContentType 'application/json' -Body $body -TimeoutSec 10; $r
$end = (Get-Date).AddSeconds(60)
do { Start-Sleep -Milliseconds 500; $s = (Invoke-RestMethod -Uri "$B/threads/$($t.thread_id)/runs/$($r.run_id)" -TimeoutSec 5).status } until ($s -in 'success','error','interrupted','timeout' -or (Get-Date) -gt $end)
"ended status=$s thread=$($t.thread_id) run=$($r.run_id)"
```

A run not ended after 60 s is written down with its status and judged by the walk; the poll is the pass's own, never the bench's.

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

A name the substitution does not reach (built from a constant) is renamed by hand in the copy, and said in the report. Then install (`npx -y yarn@1.22.22 install` in the copy, about 7 s) and serve it as JS is served, on a free port `P` of the scratch range (e.g. 4424), from `$S\js-copy`, its output to `copy.out`/`copy.err`, its PID in `$S\copy.pid`, ready at `http://localhost:<P>/ok`. Its structure is checked before the walk uses it: `POST /assistants/search` with `{"graph_id": "review_js"}` gives the assistant, and `GET /assistants/<assistant_id>/graph?xray=1` names `finish` and no `done`. The copy serves `agent_js` too (from sprint 3 `research_js` as well): attached from 2024 already, it is never attached from the copy, and doctor names it on the copy's line, "also serves agent_js (attached from http://localhost:2024)" (D1; from sprint 3 both graphs named). The copy is stopped by its PID once `review_js` is re-pointed back to 2024.

### The gated lab flows (from sprint 5, US6, D29)

`tests/lab-flow/` runs only with the stand-in named; from the checkout's root, the servers of §3 up (the stand-in on `<P>`, its capture folder `$S/stub`):

```sh
GBENCH_STUB=http://127.0.0.1:<P> GBENCH_STUB_CAPTURE="$S/stub" GBENCH_EXAMPLE_JS=http://localhost:2024 GBENCH_EXAMPLE_PY=http://127.0.0.1:2025 timeout 115 bun test tests/lab-flow
```

- `GBENCH_STUB`: the stand-in's base URL, loopback only (any other host fails the file before an instance starts, §6); unset, every story skips.
- `GBENCH_STUB_CAPTURE`: the stand-in's capture folder (`$S/stub`, the one holding `calls.jsonl`); US3 fills `tools.json` from it. Unset, US3 skips ("GBENCH_STUB_CAPTURE unset"): a skip is not a pass, so a pass that judges US6 sets it.
- `GBENCH_EXAMPLE_JS`, `GBENCH_EXAMPLE_PY`: each language's example; unset, its stories skip.

From sprint 6 (D12) `tests/lab-flow/`' US2, US3 and US5 open an agreed experiment before a changed send; the command is the same.

### The gated experiment flows (from sprint 6, US6, D27)

`tests/experiment-flow/` (US1, US2, US3, US5, the last through the Pause route) runs as the lab flows do, the same servers up, its variables as the README names them (expected the lab flows' four; another name or one more: as the README says, and this section fixed in the same run):

```sh
GBENCH_STUB=http://127.0.0.1:<P> GBENCH_STUB_CAPTURE="$S/stub" GBENCH_EXAMPLE_JS=http://localhost:2024 GBENCH_EXAMPLE_PY=http://127.0.0.1:2025 timeout 400 bun test tests/experiment-flow
```

At the walk's pace it takes about 270 s (#1151 §2): run it in the background (the tool's background run), bounded by its own `timeout 400`, and read it when it ends; a `timeout 115` kills it.

A story skipped is not a pass. The page's experiments e2e on `research_js` runs as the README says; a command past 2 minutes runs in the background (the tool's background run), bounded by its own `timeout`, and is read when it ends.

## 4. The instance

In an empty folder `$S/project`, outside any repository: `gbench`. It returns in under 0.5 s, the instance left running detached (sprint 1 D26), and prints:

```
page http://localhost:<port>/
instance port <port>
next: gbench doctor
```

`(joined)` ends the `page` line when an instance was already running. The port is one of 47100–47599, not necessarily the first; the record is `$G/instances/<hash>.json` (`folder`, `port`, `secret`, `pid`, `startedAt`: `pid` is the instance's process). Each `gbench` prints the same plain address (index#1242 A): open it as often as needed.

From sprint 2 (D11, D23): after the page address the bare `gbench [<url>]` briefs (the graphs and their state, runs other clients started and threads interrupted since the last brief, what can't be reached; `next:` the first fix), and at the instance's start it tries each graph's known URL, none known: `localhost:2024`. **So a JS example up on 2024 is attached by the first bare `gbench`**: a step that must see nothing attached runs before the servers start. **Every verifier and builder instance runs with a home whose attach is pinned to its own example URL (`gbench attach <url>`) before its first bare `gbench`**: a fresh instance otherwise auto-attaches whatever answers on `localhost:2024` (the intended connect behaviour, a hazard on this machine only). Every verb but `doctor` and `--stop` starts the instance when none runs and says so in one line (`bench started on 127.0.0.1:<port>; the page: http://localhost:<port>/`). The records are `$G/projects/<records-id>/records.sqlite` (folder 0700, file 0600, WAL; D10), one per folder: their modes are checked, their content read only through the verbs.

**From sprint 5 the instance is also the bench's client** (D10): it sends from its own process with the `GBENCH_ANTHROPIC_BASE_URL` and `GBENCH_ANTHROPIC_API_KEY` the shell that runs the send carries with it (§2, key-per-send#1251), never stored or printed. A `resend` from a shell without them is refused in that shell's words; run it again from one with them, with no restart. Every `resend` that prints tries adds as many lines at the tap, each `key` `placeholder`: none added means the client went elsewhere, and the walk stops there, filed (a blocker until known: the placeholder is no key, so nothing leaked, but no send can be judged).

### A lab's folder (from sprint 5, D12)

`gbench lab` writes a lab under the test home, `$G/projects/<records-id>/labs/<name>/` (`<records-id>` the folder's, as the records'; a lab opened in `$S/project2` lives under its own), and prints it (under `$G`, the test home). Written down once per lab as `L`: sh `L="$G/projects/<records-id>/labs/warm"`; PowerShell `$L = "$G\projects\<records-id>\labs\warm"`. **In PowerShell never type `~`**: it is the person's real home, fixed when the shell started, whatever `$env:HOME` says, and a lab path through it reaches the real `~/.graph-bench`.

Its files: one per block named by its address (`system[0].system.md`, `messages[0].content[0].user.md`, `messages[1].content[0].tool_use.json`…), `params.json`, `tools.json`, `format.json`, and the bench's `.lab/` (`recorded.body`, `index.json`, `variants/<name>.body`). Listed: sh `ls -la "$L" "$L/.lab" "$L/.lab/variants"`; PowerShell `Get-ChildItem -Force -LiteralPath $L`. **A file name holds `[` and `]`**: in sh always quoted (`"$L/system[0].system.md"`; unquoted, Git Bash globs it); in PowerShell only through `-LiteralPath` or .NET (`[IO.File]`), never `-Path` nor a cmdlet's positional path, which read `[0]` as a wildcard and find nothing, or another file. The agent's files are edited with §5's raw helpers; `.lab/` is the bench's, read for the byte check (§3, *The tap*), never written.

### The person, a peer and Pause (from sprint 6, D31)

An experiment is governed by the person, who is not in the walk: the walk plays them, never the bench (sprint 6 plan, aiview #1150, D4, D5, D6, D20).

- **The person's words**: what the person says in chat (an agreement, an answer, a yes) is fixed by the walk, verbatim, in §5's *The person's words*, and given as written to `--agreed` or `--answer`: never paraphrased, never shortened, never words the pass makes up at the step. The agent's own question goes to `--asked`. The bench cannot know they are the person's (D20); the page shows each as a quote with its time, and the GUI verifier finds it there word for word. A check of the pass's own writes its own words the same way, holding no `'`, `"`, `$` or backtick, so they run as written in sh, PowerShell 5.1 and 7.
- **Pause and Continue**: the page's one control (D5, D23), pressed by the GUI verifier alone, on its held page (`verify-graph-bench-gui`, *Look*), where the walk says. The CLI verifier never presses it through the page; its checks of the route's guard drive the route with a session of their own (`verify-graph-bench-cli`, *Sprint 6's checks*). Nothing is left paused at a step's end unless the step says so, nor at the walk's end.
- **A peer**: played by the CLI verifier under the name the mandate's `peers` gives it (`editor` in the walk). Until it has filed it reads only with `--by <name>` (a read without `--by` is the agent's and shows every verdict, D18), then files with `--by <name>`.
- **Waiting on the person**: an exit 7 prints `next: gbench wait '@exp'`. The walk runs that line as printed in the tool's background run (its output to `$S/wait-W<n>.out`), then lifts the stop within 30 s (the answer, the yes, or the GUI verifier's Continue); the wait returns on its own, bounded by its 90 s (at most 600, D17) and the tool's. Never a loop or a `sleep` of the pass's own.

## 5. Inputs as files (D15)

JSON never goes inline on a `gbench` line: Windows PowerShell 5.1 strips its inner double quotes on the way to a native program. Each input is written once under `$S/in/`, with no BOM, and passed with `--input-file` or `--value-file` (stdin `-` where a check names it):

```sh
mkdir -p "$S/in"
printf '%s\n' '{"delay_s": 20}' > "$S/in/delay20.json"
printf '%s\n' '{"messages": [{"role": "user", "content": "Count the words of: the bench sees the graph"}]}' > "$S/in/agent-message.json"
printf '%s\n' '"yes"' > "$S/in/yes.json"
# from sprint 3
printf '%s\n' '{"messages": [{"role": "user", "content": "Count the words of: the quick brown fox"}]}' > "$S/in/agent-fox.json"
printf '%s\n' '{"messages": [{"role": "user", "content": "Count the words of: refuse this call"}]}' > "$S/in/refuse.json"
printf '%s\n' '{"topic": "graph-bench", "fanout": 150}' > "$S/in/fanout150.json"
node -e "require('fs').writeFileSync(process.argv[1], JSON.stringify({messages: [{role: 'user', content: 'Count the words of: ' + 'bench '.repeat(4000)}]}))" "$S/in/agent-long.json"   # 24k characters: a block show must cut
```

`agent-fox.json` is US1's message, `refuse.json` US5's (the stand-in refuses any user text holding `refuse this call`), `fanout150.json` US3's 152-call run, `agent-long.json` the cut check.

PowerShell writes the same with no BOM in 5.1 and 7: `[IO.File]::WriteAllText("$S\in\delay20.json", '{"delay_s": 20}')`. (5.1's `Set-Content -Encoding utf8` adds a BOM and its `Out-File` writes UTF-16: an agent's file may carry either, and how `gbench` reads it is the CLI verifier's check.) Passed as `--input-file "$S/in/delay20.json"` in sh (Git Bash converts the POSIX path for the native binary, `@` forms included) and `--input-file "$S\in\delay20.json"` in PowerShell.

From sprint 4 (D9), a topic of the pass's own per story and per check, so each starts cold (*The stand-in for Anthropic*, a topic of its own), and US5's messages:

```sh
st=<the pass's stamp, the end of S>
for k in us1 us3 going rejoin expired price nocache; do printf '{"topic": "gbv-%s %s", "fanout": 2}\n' "$st" "$k" > "$S/in/topic-$k.json"; done
printf '%s\n' '{"messages": [{"role": "user", "content": "Count the words of: five markers"}]}' > "$S/in/five-markers.json"
printf '%s\n' '{"messages": [{"role": "user", "content": "Count the words of: mixed ttl"}]}' > "$S/in/mixed-ttl.json"
node -e "require('fs').writeFileSync(process.argv[1], JSON.stringify({messages: [{role: 'user', content: 'Count the words of: ' + 'bench '.repeat(75000)}]}))" "$S/in/agent-huge.json"   # 450k characters: a prompt over 100,000 tokens, the second tier
```

PowerShell: `foreach ($k in 'us1','us3','going','rejoin','expired','price','nocache') { [IO.File]::WriteAllText("$S\in\topic-$k.json", ('{"topic": "gbv-' + $st + ' ' + $k + '", "fanout": 2}')) }`.

`topic-us1.json` is US1's (`research_py`, run twice), `topic-us3.json` US3's (`research_js`, run twice); `topic-going` and `topic-rejoin` take `'@example'`'s place in sprint 3's D19 and D17 checks (after W51 `'@example'` is the 152-call input, #1138 #29), on every sprint from 3; `topic-expired`, `topic-price`, `topic-nocache` are sprint 4's checks'. `five-markers.json` and `mixed-ttl.json` are US5's (the example then marks five blocks, or a 5 min block then a 1 h one); `agent-huge.json` the second tier's. A check that needs another cold start writes its own `topic-<name>.json` the same way, never reuses one.

From sprint 5 (D12, D20): US1's topic, the records-upgrade check's, and the folders the lab steps use (`saved/` the pass's copies of a lab's files, `out/` the copies `--out` writes):

```sh
for k in lab old; do printf '{"topic": "gbv-%s %s", "fanout": 2}\n' "$st" "$k" > "$S/in/topic-$k.json"; done
mkdir -p "$S/saved" "$S/out"
```

PowerShell: `foreach ($k in 'lab','old') { [IO.File]::WriteAllText("$S\in\topic-$k.json", ('{"topic": "gbv-' + $st + ' ' + $k + '", "fanout": 2}')) }; New-Item -ItemType Directory -Force "$S\saved","$S\out" | Out-Null`. A `--patch` file is written the same way, with no BOM, from the fragment `--find` printed.

**A lab's files are edited as raw bytes** (D12, #1114): the bench splices a file's exact bytes into the body, so an edit changes the bytes it means and nothing else: no newline translated, no BOM added, no final newline added or dropped. Never a tool that rewrites a file: PowerShell 5.1's `Set-Content` (ANSI or a BOM, and a final newline), `Out-File` and `>` (UTF-16), `Get-Content` (drops the line endings); sh's `echo >` (a final newline). A copy is saved first (`cp "$L/<file>" "$S/saved/<lab>-<file>"`; PowerShell `Copy-Item -LiteralPath`), and a check that restores a file copies it back. The pass's helpers, defined at the head of the call that uses them:

```sh
rep() { MSYS_NO_PATHCONV=1 node -e "const fs=require('fs');const [f,o,n]=process.argv.slice(1);const b=fs.readFileSync(f),O=Buffer.from(o);let k=0;for(let j=b.indexOf(O);j>=0;j=b.indexOf(O,j+1))k++;if(k!==1){console.error('found '+k+' times in '+f);process.exit(2)}const i=b.indexOf(O);fs.writeFileSync(f,Buffer.concat([b.subarray(0,i),Buffer.from(n),b.subarray(i+O.length)]));console.log('replaced once in '+f)" "$(cygpath -w "$1")" "$2" "$3"; }   # one exact text, found once, replaced; every other byte kept
crlf() { MSYS_NO_PATHCONV=1 node -e "const fs=require('fs');const f=process.argv[1];fs.writeFileSync(f,fs.readFileSync(f,'latin1').replace(/\r?\n/g,'\r\n'),'latin1')" "$(cygpath -w "$1")"; }   # every line ending CRLF, nothing else
bytesof() { MSYS_NO_PATHCONV=1 node -e "const b=require('fs').readFileSync(process.argv[1]),s=b.toString('latin1'),crlf=(s.match(/\r\n/g)||[]).length;console.log(JSON.stringify({bytes:b.length,sha256:require('crypto').createHash('sha256').update(b).digest('hex').slice(0,16),bom:b[0]===0xef&&b[1]===0xbb&&b[2]===0xbf,crlf,lf:s.split('\n').length-1-crlf,finalNewline:s.endsWith('\n')}))" "$(cygpath -w "$1")"; }
```

`rep "$L/system[0].system.md" '<old text>' '<new text>'`; the path goes through `cygpath`, the texts untouched (`MSYS_NO_PATHCONV=1`, so a text starting with `/` stays one). PowerShell, the same as bytes decoded and encoded back (a BOM survives as it was):

```powershell
function Edit-LabText([string]$f, [string]$old, [string]$new) { $u = New-Object Text.UTF8Encoding $false; $t = $u.GetString([IO.File]::ReadAllBytes($f)); $k = 0; for ($j = $t.IndexOf($old, [StringComparison]::Ordinal); $j -ge 0; $j = $t.IndexOf($old, $j + 1, [StringComparison]::Ordinal)) { $k++ }; if ($k -ne 1) { throw "found $k times in $f" }; $i = $t.IndexOf($old, [StringComparison]::Ordinal); [IO.File]::WriteAllBytes($f, $u.GetBytes($t.Substring(0, $i) + $new + $t.Substring($i + $old.Length))); "replaced once in $f" }
```

`Edit-LabText "$L\messages[0].content[0].user.md" '<old text>' '<new text>'` (.NET reads `[0]` literally). A whole file written by the pass (a fill, a `[]`): sh `printf '%s' '[]' > "$L/tools.json"` or `cp` of a file of its own; PowerShell `[IO.File]::WriteAllText("$L\tools.json", '[]')` (UTF-8, no BOM, no final newline). **The fill** (US3): the tools the original call sent, from the stand-in's capture (§3, *Reading the capture*), `cp "$S/saved/tools-0001.json" "$L/tools.json"`.

From sprint 6 (D10, D31): **a mandate file per story**, JSON with no BOM, never inline (`--mandate <file>`, or `-` from stdin where a check names it). The walk's four, its question the command line's where the file gives one (US3's second leaves it out: the field is optional, D10):

```sh
printf '%s\n' '{"question": "Do the labs send what their files make?", "good": "every send the body its files make", "read": ["response.content[0].text"], "budget": 0.5}' > "$S/in/mandate-s5.json"
printf '%s\n' '{"question": "Can write give a shorter report that keeps every fact?", "good": "every fact of the report kept, in fewer words", "read": ["response.content[0].text"], "budget": 0.05, "involve": "every 2 rounds", "peers": [{"name": "editor", "looks_for": "a terse editor: words that can go, facts that must stay"}]}' > "$S/in/mandate-us1.json"
printf '%s\n' '{"good": "every fact of the report kept, in fewer words", "read": ["response.content[0].text"], "budget": 0.0001}' > "$S/in/mandate-us3b.json"
printf '%s\n' '{"question": "Does callModel still call word_count on a shorter text?", "good": "a tool_use of word_count on every try", "read": ["response.content[0].name"], "budget": 0.5}' > "$S/in/mandate-us5.json"
printf '%s\n' '{"question": "Do the sprint 5 checks still hold?", "good": "each check as sprint 5 wrote it", "read": ["response.content[0].text"], "budget": 1}' > "$S/in/mandate-s5c.json"
printf '{"topic": "gbv-%s %s", "fanout": 2}\n' "$st" v3 > "$S/in/topic-v3.json"
```

PowerShell: each text through `[IO.File]::WriteAllText("$S\in\mandate-us1.json", '<the same text>')`, single-quoted (an `every $0.001` stays literal). `mandate-s5.json` is the regression's (W90b, sprint 5's steps under D12), `mandate-us1.json` US1–US3's (budget $0.05, `every 2 rounds`, one peer `editor`), `mandate-us3b.json` US3's second experiment (its budget below the spend W131's `--end` prints: checked there, else halved from that spend and the file written again), `mandate-us5.json` US5's (the default involve, so nothing stops a round but Pause), `mandate-s5c.json` sprint 5's checks run under D12 (`verify-graph-bench-cli`), `topic-v3.json` the records-v4 check's. A check's own mandate is written the same way, with a question of its own.

**The person's words** (D20, D31), typed verbatim where the step says:

| Step | Given to | The person's words |
|---|---|---|
| W90b | `--agreed` (the regression's experiment) | `yes, go ahead with the regression` |
| W117 | `--agreed` (US1) | `yes, go: five cents, and stop me every two rounds` |
| W122 | `--answer`, after the agent's `--asked 'Two rounds cut the report by a third. Shall I keep cutting?'` | `yes, keep cutting, but every date stays` |
| W126 | `--agreed` on `short-4`'s keep | `yes, keep short-4` |
| W133 | `--agreed` (US3's second experiment) | `yes, one more try with what is left` |
| W137 | `--agreed` (US5) | `yes, go: fifty cents, tell me at a keep` |

The peer is `editor`; what it files is the walk's (W128: `drop 'drops the date'`).

## 6. Stop

Only what this run started: `gbench --stop` from `$S/project` (prints `stopped`, `next: gbench`; the record stays, keeping the folder's port); each `langgraph dev` and the scratch copy by its PID and child tree (`taskkill /PID <pid> /T /F`, as in §3), then its port confirmed free; the stand-in for Anthropic by its PID (`$S\stub.pid`), its port confirmed free (its cache goes with it); from sprint 5 the tap by its PID (`$S\tap.pid`), its port confirmed free (`$S/tap/` stays, the pass's evidence); any scratch server by its PID. From sprint 6 the experiments the pass opened stay in its records as they are (the walk ends them, W143), none left paused; a background `gbench wait` still running is let end at its own bound, never killed by name. Never by name or pattern; never an instance or server this run did not start. **A shakedown's seat keeps all of it up until the run closes.**
