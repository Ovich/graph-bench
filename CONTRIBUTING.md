# Contributing

Thank you for helping. graph-bench is maintained by one person, so small, focused pull requests are the ones that land.

## How

1. Fork the repository and branch from `main`.
2. `bun install`, then make the change.
3. Check it: `bun test`, `bun run typecheck`, `bunx biome check .`; or all of it, the browser and the example servers included, with `node tools/check.mjs` (README, Building from source).
4. For a change to what the page or the commands read, three proofs of this checkout against the latest release, `<ref>` its tag, on records they make themselves:
   - `bun run page:answers --against <ref>`: every address of the page answers as it did there, each difference listed.
   - `bun run page:wait --against <ref>`, about 15 minutes: how long the page waits while an experiment replays, and the agent's commands beside that release's; it fails where the page waits too long or a command got slower.
   - `bun run verbs:answers --against <ref>`, about 10 minutes: every command that only reads prints what it did there, word for word, and takes no longer; `--words` leaves the times out.
5. Open a pull request against `main` that says what changed and why. For a change to what the CLI prints or the page shows, say how you checked it by hand.

Only the maintainer merges. Every change to `main` goes through a pull request.

## Rules

- The conventions in [AGENTS.md](AGENTS.md) apply to every change, a coding agent's included.
- Never commit a key or a token (`GBENCH_ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY`, `LANGSMITH_API_KEY` or any other). Tests and CI run against the examples' stand-in for Anthropic and need none.
- graph-bench attaches to a project by URL only: nothing in the workspace imports `examples/`.
- To report a vulnerability, see [SECURITY.md](SECURITY.md), not an issue.

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
