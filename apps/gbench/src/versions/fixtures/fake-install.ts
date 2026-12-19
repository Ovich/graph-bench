// A stand-in install in versions' tests: one line per run in the worktree's `installs.txt`, the `node_modules` an install of
// a yarn.lock leaves, what the project's postinstall builds from its own source (`tone.txt` into `built/`), and a package
// that builds itself from that source once, as a package manager does it: never again while the package is there.
import { appendFileSync, copyFileSync, existsSync, mkdirSync } from "node:fs";

appendFileSync("installs.txt", "installed\n");
mkdirSync("node_modules", { recursive: true });
if (existsSync("tone.txt")) {
	mkdirSync("built", { recursive: true });
	copyFileSync("tone.txt", "built/tone.txt");
	if (!existsSync("node_modules/client")) {
		mkdirSync("node_modules/client");
		copyFileSync("tone.txt", "node_modules/client/made.txt");
	}
}
