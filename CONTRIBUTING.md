# Contributing

Thank you for helping. graph-bench is maintained by one person, so small, focused pull requests are the ones that land.

## How

1. Fork the repository and branch from `main`.
2. `bun install`, then make the change.
3. Check it: `bun test`, `bun run typecheck`, `bunx biome check .`; or all of it, the browser and the example servers included, with `node tools/check.mjs` (README, Building from source).
4. Open a pull request against `main` that says what changed and why. For a change to what the CLI prints or the page shows, say how you checked it by hand.

Only the maintainer merges. Every change to `main` goes through a pull request.

## Rules

- The conventions in [AGENTS.md](AGENTS.md) apply to every change, a coding agent's included.
- Never commit a key or a token (`GBENCH_ANTHROPIC_API_KEY`, `ANTHROPIC_API_KEY`, `LANGSMITH_API_KEY` or any other). Tests and CI run against the examples' stand-in for Anthropic and need none.
- graph-bench attaches to a project by URL only: nothing in the workspace imports `examples/`.
- To report a vulnerability, see [SECURITY.md](SECURITY.md), not an issue.

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
