# graph-bench

A local bench for LangGraph apps, in Python or JS.

It records what your graphs do, down to each model call, with its cost and its prompt cache. And it tells you whether a change of your code made the outputs better: it replays your recorded runs on the old code and on the new, and has the outputs judged side by side by judges that don't know which is which.

You rarely run it yourself. A coding agent does, with the `gbench` command: you give it a goal and a budget, it works on its own and tells you what it found. You look at a page on your machine when you want to.

Everything stays on your machine, except the model calls you agree to and what your coding agent and its judges read. Source, issues and the full README: <https://github.com/Ovich/graph-bench>.

## Install

For Claude Code, add the skill; it runs the bench at the version it was written for, with nothing else to install:

```
/plugin marketplace add Ovich/graph-bench-skills
/plugin install graph-bench@graph-bench
```

On its own, with Node 18 or newer. Pin the version you checked, never "latest":

```sh
npx -y graph-bench@0.4.21 --version
```

or install it once and run `gbench`:

```sh
npm install -g graph-bench@0.4.21
gbench --help
```

npm installs the main package and only the binary for your machine, from its optional dependencies; do not install with `--no-optional` or `--omit=optional`.

### Verify what you installed

- **Provenance**: the packages are published from this repository's release workflow with npm trusted publishing. `npm audit signatures` in a project that installed them checks the registry signatures and the provenance attestations.
- **Checksums**: each release's notes on GitHub list the SHA-256 of every platform binary. Compare the binary npm installed (`node_modules/@graph-bench/<os>-<cpu>/bin/`) with `sha256sum` (`shasum -a 256` on macOS, `Get-FileHash` on Windows).
- **Read the hook before you turn capture on**: the `graph-bench` package carries the files capture loads into your server, `capture/node/*.mjs` and `capture/python/graph_bench_capture.py`, as readable copies of the exact bytes the binary embeds.

## Supported platforms

| OS            | CPU        |
| ------------- | ---------- |
| Windows       | x64        |
| macOS         | x64, arm64 |
| Linux (glibc) | x64, arm64 |

## First commands

From your LangGraph project's folder:

```sh
gbench http://localhost:2024   # attach your running Agent Server, print the page's address
gbench run <graph> --input '@example'
gbench show <graph>/@last      # that run: its steps, its model calls, its cost
gbench doctor                  # check the servers and the bench
gbench --help                  # every command
```

Once a day, `gbench doctor` asks npm whether a newer version is out. It sends nothing about you or your project; `GBENCH_NO_UPDATE_CHECK=1` turns it off.

## Make a step better

```sh
gbench start experiment.yaml         # open the experiment on today's commit: what your graph plays from now on is its cases
gbench try ../my-work --cases 8      # the last commit of that folder, replayed on 8 cases and judged
gbench finish v2 --confirm --cases 8 # check it on cases no version was tried on
gbench finish                        # end it, and write the report
```

`experiment.yaml` says what you want to see, which graph or step to improve, and, once you have read outputs, what to ask of them; `gbench start --help` shows one whole. The bench serves each version itself, from a copy of its commit with the packages of your lockfile, so your folder is never touched. The judges are fresh Claude agents that the skill launches, on your Claude subscription. The replays call your models with your project's own key, within the daily budget you set: `gbench budget 15 --ok 'up to $15 a day'`.

## An app with no Agent Server

An app that runs its graphs in its own Node or Python process, with no `langgraph.json`, is read from its model calls. `gbench capture on`, in the app's folder, prints how to start the app with the hook loaded (Node) or, once you say yes, writes the `.pth` into its virtual environment (Python); each invoke then appears as a run. For a Node app, `gbench record <your app's command>` does both in one line. Pass `{ metadata: { graph_id: "<name>" } }` when you invoke a graph to name it; unnamed runs show under `app`. Bun processes are not supported yet.

## What capture records

By default the bench records nothing of your model calls: it reads what the Agent Server's API and streams give, which never carry a call's tools, `tool_choice`, thinking or effort. **Capture** is the opt-in that adds the exact calls. It is off until you run `gbench capture on` in your project's folder, which shows what it will write and asks yes or no first.

- **What is captured**: the full request and response bodies of every model call your server makes (prompts, tool definitions, answers), their timing, and the thread, run, step and task each belongs to.
- **The store, for JavaScript graphs**: the same hook also keeps each graph call's input, configuration and output, and what it read and wrote in the LangGraph store, so a whole graph can be replayed on a private copy of it.
- **How**: a small hook (a Node `--import` file, or a Python `.pth` file in the project's virtual environment) loaded into the Agent Server's own process. It is inert unless the variable `GBENCH_CAPTURE_DIR` is set in that process (the Python `.pth` file is read by every process of that virtual environment, tests and a REPL included, but the hook then decides when the HTTP library is imported, and does nothing while the variable is unset), which `gbench capture on` writes into the server's env file: so it covers the server you start with that file and the child processes that inherit the variable, and nothing else on your machine.
- **Where**: JSON lines under `~/.graph-bench/projects/<hash>/capture/`, one file per process and UTC day, then into the project's records in `~/.graph-bench/projects/<hash>/records.sqlite`, on this machine (one project for every checkout of a repository).
- **What is redacted**: every request and response header outside this list has its value replaced by `[redacted]` before anything is written, so an API key in a header never reaches a file: `content-type`, `content-length`, `accept`, `accept-encoding`, `anthropic-version`, `anthropic-beta`, `user-agent`, `x-stainless-*`, and on a response `content-encoding`, `request-id`. In a graph call's configuration and output, what looks like a secret (a token, a password, an API key) is left out too. **Bodies are not redacted**: whatever your prompts contain, they are stored as sent, and so are a graph call's input and the store's values.
- **Which calls**: those to `api.anthropic.com`, or to any host at a path ending in `/v1/messages`. Calls made by a client the hook cannot see (for example Python's `requests`, `aiohttp` or `urllib`) are not captured; `gbench doctor` says `bypass` when it sees one.
- **Retention**: 7 days by default (`gbench capture --retention <days>`) for the capture files and the calls of no kept run, deleted when the bench's instance starts; the calls and the store capture of a run kept by recording go with that run.
- **It never leaves this machine**: the hook makes no network call and sends no telemetry; the bench's instance listens on the loopback only (`127.0.0.1`, and `::1` where the machine has it).
- **Development servers only**: the hook does nothing when `CI` is set, and `gbench capture on` refuses then. Never turn it on for a deployed server.
- **Turn it off, delete it**: `gbench capture off` removes exactly what `on` wrote (a line merged into an existing `NODE_OPTIONS` is taken out and the rest of its value restored); `gbench purge` deletes the captured calls and the raw capture files of servers that have ended, `gbench purge <graph_id>` one graph's (a file that also holds other graphs' calls is rewritten without the purged ones), `gbench purge exp:<n>` one ended experiment, `gbench purge --all --ok '<your words>'` every record of the project, its lab folders, what the judges read and wrote and the copies an upgrade kept. No purge touches a running server's file of today. Each says what it removed.

`gbench capture --dry-run` runs the hook's own redaction on a request carrying a made-up API key and prints the record as it would be stored; `gbench doctor` prints, per attached server, `capture active`, `capture on · no graph call since it started`, `capture bypass: <reason>` or `capture off`, and `key redacted: yes` from the same self-test.

## Threat model

What the bench can read and what could go wrong, plainly.

- **The bench is a program you run as yourself.** `gbench` and its instance run with your user's permissions: a compromised build could read any file your user can. That is why the install is pinned, the binaries are checksummed and published with provenance, and the capture hook is readable before you install. The binary does not read a `.env` or `bunfig.toml` from your project, and its instance runs in `~/.graph-bench`, not in your project.
- **Your API key.** `gbench resend` sends with `GBENCH_ANTHROPIC_API_KEY` from the environment of the shell that runs the send, else from a `.env` you write yourself for the project in the bench's home (`gbench doctor`'s last line says where), carried with that send only. In that file the key is out of your repository and of the system's environment, which every process reads; an agent running as you can still open it, as it can your app's env file, so give it a key with a spending limit. A call lab's Run on the page sends with your app's own `ANTHROPIC_API_KEY` (and `ANTHROPIC_BASE_URL`), read from the env file your `langgraph.json` names when the page asks whether Run can go and again at each press, and never kept. The bench writes neither to a file. Your server's own key stays in its env file: the hook redacts it from headers but sits inside the process that holds it.
- **What the hook can see.** Inside your server's process it sees every model call in full, request and response, and whatever your code puts in them: user messages, customer data, secrets pasted into a prompt. It writes the bodies as they are and the headers by allowlist. A hook is code running in your server: read it (a few short files), keep it to development, and turn it off with `gbench capture off`.
- **What an agent or a judge reads leaves with it.** When a coding agent reads a call with `gbench show`, the prompt, the tool results and the answer become part of that agent's context, and so of whatever service the agent runs on. The same goes for an experiment's judges: each reads outputs of your graph, recorded or replayed, and what your reader adds to them. Capture a development server fed with data you would let that agent read, and `gbench purge` afterwards.
- **Local files.** The records and captures are readable by your user only (mode `0700`/`0600` on POSIX; on Windows, your profile's own access rules). Anything else running as you can read them.
- **The page and the instance.** They listen on the loopback only (`127.0.0.1`, and `::1` where the machine has it); the page is a plain `http://localhost:<port>/`, with no token or session (a local tool); see [SECURITY.md](SECURITY.md) for the known limits and how to report a vulnerability privately.

graph-bench is an independent project, not affiliated with or endorsed by LangChain, Inc. or Anthropic.

## License

MIT
