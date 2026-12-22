---
name: dev-loop
description: Use when starting or updating the dev loop: the bench run from live source, with a client agent on the CLI and the person (or a watched-browser agent) on the page, so a merged fix reaches them without an npm release. Not for releases.
---

# Dev loop

The bench from live source on a git ref (`tools/dev-loop/`, `docs/dev-loop.md`).

Which project, which home:

- The client agent runs `gbench-dev` from the checkout it works in, worktrees included: every checkout of a repository opens one project: the repository and the folder of the `langgraph.json` it serves from (T68); a `gbench.json` is found walking up from there and never changes which project it is. At the root of a repository serving graphs from several folders, gbench refuses and names one line per server folder to run from (T68c). A scratch copy outside git is a project of its own.
- The index at `http://localhost:4174` is the real home's (`~/.graph-bench`): it shows only real projects.
- Our own verifiers, tests and forks' live checks never use the real home: `GBENCH_HOME=~/.graph-bench-test` and `GBENCH_NO_HUB=1` (AGENTS.md rule 0e).

1. Run `bun run dev:loop [<ref>]` from the repo checkout `C:\GBENCH\graph-bench`, kept detached on origin/main (`git fetch; git checkout --detach origin/main` first; every graph-bench folder lives under `C:\GBENCH`, never at the drive root) and read its three lines: the sha and subject, the shim path, the line for the client.
2. Send the client agent the printed line by cross-session message: the shim path instead of `npx -y graph-bench@x`; no `--stop` is needed, since the shim's build replaces a running instance or hub of another build. Find the client with ListAgents. Never touch the client's folder.
3. Tell the person, in one message: the sha being run, that the client is switching, and the page: the plain `http://localhost:<port>/` the client's `gbench-dev` prints, the same on every start; it can be bookmarked.
4. After each merge to main, run `bun run dev:loop` again, tell the client, and tell the person what changed (the printed log).

Doing the work in dev mode:

- The work is done by **forks** of this session (Agent tool, `subagent_type: fork`), one per slice or fix, each in its own worktree under `C:\GBENCH\wt\<slice>` (one parent, never a new folder at the drive root) on its own branch, with a PR to `main`. Before reporting, a fork stops every process it started, the lean gate's `workbench-codebase` page server included: `check` starts one itself even without `--serve` (find it by `server.mjs --serve <worktree>` in its command line); it keeps the worktree folder locked. After the merge the session removes that worktree (`git worktree remove --force`) and its folder; the branch stays. The session does not build itself; it stays light to decide, merge and talk.
- Every product change (new or changed behaviour; a fix restoring intended behaviour excepted) has its spec cold-read by a fresh subagent (the `cold-read` skill) until it says ready, before any build starts.
- The cold reader gives its own size estimate (production lines, without tests); the spec's stop line is set from the higher of the two estimates, plus a stated cut order.
- Before a slice's build is sent, a fork writes its spec as an aiview `module` document: modules, an architecture diagram, sequence diagrams, interfaces as signatures, tests, and a stop rule if it cannot stay small. The person reads it; the build fork is sent only after that.
- Keep new code lean (fewest lines, reuse existing paths, no new abstractions; no sweeps over existing code). Before opening its PR, a fork runs the lean gate from its branch: `node C:\GBENCH\graph-bench\.claude\skills\workbench-codebase\core\cli.mjs check` (a local, git-ignored copy of JOBAPP's skill; its `overview`, `hotspots`, `shallow`, `single-use` and `open` help too), and fixes any structural regression it names; the session runs it again before merging.
- Before merging, run `node tools/pre-merge.mjs <branch> <tip>` (a swarm's too, before `merge-lock`): it prints what the merge touches and refuses one that would undo work the tip gained after the branch began (74243e23), naming each file and commit; refused, the branch is rebased, never merged. Then read `gh pr diff <n> --name-only`: every file must belong to the slice. A PR touching files outside its scope (above all, older versions of files other PRs changed) is sent back, never merged. Forks rebase on `origin/main` right before opening the PR, never squash onto an older base, and never use `git stash` (the stash stack is shared).
- CI is manual (Actions billing): before its PR, a fork runs the flow suite of the area it touched (`tests/{calls,lab,experiment,cost-cache}-flow`, against the examples stack with `GBENCH_HOME` set to a temp home and `GBENCH_NO_HUB=1`) and states the result in the PR; the session runs CI by hand before a release.
- A slice with a screen follows its prototype (AGENTS.md rule 0c); a fork updates the prototype first if the design changes.
- When a fork reports: merge its PR, rerun `bun run dev:loop`, tell the client, and tell the person what changed; the page address stays the same.
- Feedback from the person or the client goes to the next fork, or back to the same one, as a fix in the same loop. An npm release happens only when the person says a set is good.

Boundaries:

- Stop only what you started; the tool never stops an instance.
- Never use port 2024.
- Never set `ANTHROPIC_*`.
- A dev build may upgrade the client's records schema; older npm versions then refuse them until a release catches up. Say it to the client.

Ending: give the client the line in `docs/dev-loop.md` for going back to npm.
