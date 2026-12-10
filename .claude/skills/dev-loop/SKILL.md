---
name: dev-loop
description: Use when starting or updating the dev loop: the bench run from live source, with a client agent on the CLI and the person (or a watched-browser agent) on the page, so a merged fix reaches them without an npm release. Not for releases.
---

# Dev loop

The bench from live source on a git ref (`tools/dev-loop/`, `docs/dev-loop.md`).

1. Run `bun run dev:loop [<ref>]` and read its three lines: the sha and subject, the shim path, the line for the client.
2. Send the client agent the printed line by cross-session message: the shim path instead of `npx -y graph-bench@x`, and `<shim> --stop` once now (dev and npm report the same version, so the other one's running instance would be joined) and after each update. Find the client with ListAgents. Never touch the client's folder.
3. Tell the person, in one message: the sha being run, that the client is switching, and the page. Ask the client for the page link its `gbench-dev` prints and pass it on; the person (or a watched-browser agent) opens it in a browser only, never with curl. From 0.1.10 the page is a plain `http://localhost:<port>/`, given directly.
4. After each merge to main, run `bun run dev:loop` again, tell the client to `--stop` once, and tell the person what changed (the printed log).

Boundaries:

- Stop only what you started; the tool never stops an instance.
- Never use port 2024.
- Never set `ANTHROPIC_*`.
- A dev build may upgrade the client's records schema; older npm versions then refuse them until a release catches up. Say it to the client.

Ending: give the client the line in `docs/dev-loop.md` for going back to npm.
