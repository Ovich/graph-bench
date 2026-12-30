// Scratch repositories for the tests of one project per repository: a main checkout with one commit, and its worktrees.

import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git as gitAnswer } from "./git";

export function git(folder: string, ...args: string[]): string {
	const { isDone, output, refusal } = gitAnswer(
		folder,
		"-c",
		"user.name=test",
		"-c",
		"user.email=test@example.com",
		// no clean-up after each commit: a git process more each time
		"-c",
		"maintenance.auto=false",
		...args,
	);
	if (!isDone) throw new Error(`git ${args.join(" ")}: ${refusal}`);
	return output.trim();
}

/** A repository `app` on `main` holding `packages/graph`, in a scratch folder of its own. */
export function scratchRepository() {
	const scratch = realpathSync.native(
		mkdtempSync(join(tmpdir(), "gbench-repo-")),
	);
	const main = join(scratch, "app");
	mkdirSync(join(main, "packages", "graph"), { recursive: true });
	git(main, "init", "-q", "-b", "main");
	// a file checked out is the one committed, whatever line endings this machine's git writes
	git(main, "config", "core.autocrlf", "false");
	writeFileSync(join(main, "packages", "graph", "readme.md"), "graph\n");
	git(main, "add", ".");
	git(main, "commit", "-qm", "first");
	return {
		scratch,
		main,
		/** A linked worktree on a branch of its name. */
		worktree(name: string): string {
			const path = join(scratch, name);
			git(main, "worktree", "add", "-q", "-b", name, path);
			return path;
		},
	};
}
