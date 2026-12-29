# Security

## Reporting a vulnerability

Please report a vulnerability privately, through GitHub's **Report a vulnerability** button on this repository's **Security** tab. Do not open a public issue for it.

Say what you found, how to reproduce it and what it lets an attacker do. You will get an answer within a week.

Never paste a real API key, token or private data in a report, an issue or a pull request.

## What graph-bench exposes

- `gbench` runs a local instance that listens on the loopback only: `127.0.0.1`, and `::1` where the machine has it (a browser given `localhost` tries `::1` first). Its page is a plain `http://localhost:<port>/` with no token or session: graph-bench is a local tool for one person, and any program running as you can read it, as with any local dev server. The CLI talks to the instance with a secret kept in a file only your user can read (it names the process, it is not a guard).
- The bench sends model calls with `GBENCH_ANTHROPIC_API_KEY`, read from the environment of the shell that runs the send, else from the `.env` you write yourself for the project in the bench's home, and carried with that send only. The bench only reads that file; any program running as you can open it. One exception: a call lab's Run on the page sends with your app's own `ANTHROPIC_API_KEY` (and `ANTHROPIC_BASE_URL`, when set), read from the env file your `langgraph.json` names when the page asks whether Run can go and again at each press, and never kept; the page has no token, so any program running as you can ask for a Run, held to the budget as a `resend` is. No key is written to a file, printed, logged or stored. The bench never reads `GBENCH_ANTHROPIC_API_KEY`, `GBENCH_ANTHROPIC_BASE_URL` or `GBENCH_ATTACH_AUTHORIZATION` from a file in the project's folder: the `gbench` binary is built with Bun's `.env` and `bunfig.toml` autoload off, and its instance runs in `~/.graph-bench`.
- It reads your LangGraph Agent Server through its API, as LangGraph Studio does, and stores what it reads under `~/.graph-bench`.
- What a server or a model sends is data, never a command: a `graph_id` a command line cannot carry bare is not attached, a lab file's name never leaves the lab's folder, and the CLI's `next:` lines are built by the bench alone (a value no shell quoting carries makes a hint, never a line).

Supported version: the latest commit on `main`, its built `gbench` binary (run from source, `bun` loads a `.env` and a `bunfig.toml` from the working folder as it always does).

## Known limits

- `GBENCH_ATTACH_AUTHORIZATION`, when set, is sent to every attached server.
