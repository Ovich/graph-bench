// A stand-in install in versions' tests: one line per run in the worktree's `installs.txt`, and the `node_modules` an
// install of a yarn.lock leaves.
import { appendFileSync, mkdirSync } from "node:fs";

appendFileSync("installs.txt", "installed\n");
mkdirSync("node_modules", { recursive: true });
