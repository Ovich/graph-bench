# The paired walk

The page shows what the agent does, so neither verifier judges the whole product alone: the CLI verifier drives, as the agent does; the GUI verifier watches, as the person does. Both run at once on the swarm board, in the shakedown and in the verify (sprint 1 plan D35). Each still walks its own side's checks around the walk (the CLI's exit codes, bounds and `next:` lines; the page's look, themes, keyboard).

## Roles

- **The CLI verifier drives.** It owns `S` and every step of `run-graph-bench` (build, home, servers, instance, stop). For each walk step it runs the command in both shells, judges the output and exit code, then posts to the GUI verifier: `W<n> ran <command> · exit <code> · page should now show: <the step's expected page>`, and waits for the answer, at most 30 s, before the next step.
- **The GUI verifier watches.** It never runs a `gbench` verb nor starts a server: it is the person, whose one control is Pause (sprint 6). It opens the link the CLI verifier posts, and answers each step `W<n> seen` or `W<n> not seen: <what the page shows>` with a screenshot path, within 10 s of the post, the page given the product's own bound to follow (10 s unless the sprint's plan says less).
- **A step not seen is one finding of the pair**, filed once by the GUI verifier, `seen by: cli+gui`, the CLI's output and the page's screenshot both in its evidence. The CLI verifier never files the same divergence.
- **Alone** (one verifier dispatched without the other): the GUI verifier runs the walk's commands itself in a terminal, bounded; the CLI verifier skips the page column and says so in its inputs.

## The walk, by sprint

Each sprint's plan adds its steps when it is approved; every pass walks its sprint's steps and the earlier ones as a regression. A step's expected page is a state the sprint delivers; one it does not deliver yet is a question, never a finding.

### Sprint 1 · grounding

| Step | The CLI verifier runs | Expected output | The page should show |
|---|---|---|---|
| W1 | `gbench` in `$S/project` | `page <link>`, `next:`; exit 0 | the link opens the frame: top bar, sidebar with the sources lights grey ("no server attached", "no traces yet"), the empty state "No graph attached yet" with `gbench doctor --url http://localhost:2024` (D28), the Activity line |
| W2 | `gbench` again | a fresh link, `(joined)`, the same port; exit 0 | the new link opens a session; the W1 link, opened again in a fresh context, gets "a link already used or expired" with how to get a new one (sprint 1 D20) |
| W3 | `gbench doctor --url 2024` (JS example up) | one line for the server: URL, language, its `graph_id`s; the instance's port and that it runs; `next:`; exit 0 | unchanged: doctor attaches nothing in sprint 1, so the page invents no server or graph |
| W3b | `gbench doctor --url 2025` (Python example up) | one line for the server: URL, `python`, its `graph_id`; `next:`; exit 0 | unchanged |
| W4 | `gbench doctor --url 2099` (nothing there) | unreachable, why, `next:`; exit 5 | unchanged |
| W5 | `gbench --stop`, the page open | `stopped`; exit 0 | within 10 s, "the bench disconnected": the last state kept, `gbench` named to start it (sprint 1 D20); never a blank page or a raw error |
| W6 | `gbench` | the same port as W1, a fresh link; exit 0 | the page left open at W5 leaves "the bench disconnected" for "a link already used or expired" (no old session resumes, D20); the new link opens the frame as in W1 |
