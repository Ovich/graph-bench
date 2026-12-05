# Security

## Reporting a vulnerability

Please report a vulnerability privately, through GitHub's **Report a vulnerability** button on this repository's **Security** tab. Do not open a public issue for it.

Say what you found, how to reproduce it and what it lets an attacker do. You will get an answer within a week.

Never paste a real API key, token or private data in a report, an issue or a pull request.

## What graph-bench exposes

- `gbench` runs a local instance that listens on `127.0.0.1` only. Its page opens through a one-time link and keeps a session cookie (`HttpOnly`, `SameSite=Strict`); the CLI talks to the instance with a secret kept in a file only your user can read.
- The bench sends model calls only with `GBENCH_ANTHROPIC_API_KEY`, read from the environment of the shell that starts it, and never writes it to a file.
- It reads your LangGraph Agent Server through its API, as LangGraph Studio does, and stores what it reads under `~/.graph-bench`.

Supported version: the latest commit on `main`.
