---
name: dev-loop
description: Use when starting or updating the dev loop: the bench run from live source, with a client agent on the CLI and the person (or a watched-browser agent) on the page, so a merged fix reaches them without an npm release. Not for releases.
---

# Dev loop

The bench from live source on a git ref (`tools/dev-loop/`, `docs/dev-loop.md`).

1. Run `bun run dev:loop [<ref>]` and read its three lines: the sha and subject, the shim path, the line for the client.
2. Send the client agent the printed line by cross-session message: the shim path instead of `npx -y graph-bench@x`, and `<shim> --stop` once now (dev and npm report the same version, so the other one's running instance would be joined) and after each update. Find the client with ListAgents. Never touch the client's folder.
3. The GUI seat opens the page link the client's `gbench-dev` prints, in a browser only, never curl.
4. After each merge to main, run `bun run dev:loop` again and tell the client to `--stop` once.

Boundaries:

- Stop only what you started; the tool never stops an instance.
- Never use port 2024.
- Never set `ANTHROPIC_*`.
- A dev build may upgrade the client's records schema; older npm versions then refuse them until a release catches up. Say it to the client.

Ending: give the client the line in `docs/dev-loop.md` for going back to npm.
