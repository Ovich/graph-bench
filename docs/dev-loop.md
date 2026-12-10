# Dev loop

The bench from live source on a git ref, so a merged fix reaches a client in seconds, without an npm release.

- `bun run dev:loop [<ref>]` (default: `origin/main`, then the last ref): sets up or updates the worktree `~/.graph-bench-dev/src` (detached, `bun install` only when `bun.lock` changed), writes the shim `~/.graph-bench-dev/bin/gbench-dev(.cmd)`, prints the sha, the shim path and the line for the client.
- Two seats: the GUI seat (the person) opens the plain page address the shim prints (`http://localhost:<port>/`, the same on every start); the CLI seat (a client agent) runs the shim on its own project.
- Client agent: use the shim path instead of `npx -y graph-bench@x`. After each update run `<shim> --stop` once in the project folder, then continue: a running instance keeps the old code. The tool never stops an instance.
- One version per project at a time: `--stop` before switching.
- Back to npm: `<shim> --stop`, then `npx -y graph-bench@<latest>`.
- Warning: the dev build may upgrade a project's records schema; an older npm version then refuses that project until a release catches up.
