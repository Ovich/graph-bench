// A stand-in install in versions' tests: one line per run in the worktree's `installs.txt`.
import { appendFileSync } from "node:fs";

appendFileSync("installs.txt", "installed\n");
