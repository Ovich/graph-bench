// Scratch repositories for the tests of one project per repository: a main checkout with one commit, and its worktrees.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitEnvironment } from "./git-environment";

export function git(folder: string, ...args: string[]): string {
	const ran = spawnSync(
		"git",
		[
			"-C",
			folder,
			"-c",
			"user.name=test",
			"-c",
			"user.email=test@example.com",
			// no clean-up after each commit: a git process more each time
			"-c",
			"maintenance.auto=false",
			...args,
		],
		{ encoding: "utf8", env: gitEnvironment(), windowsHide: true },
	);
	if (ran.status !== 0) throw new Error(`git ${args.join(" ")}: ${ran.stderr}`);
	return ran.stdout.trim();
}

/** A repository `app` on `main` holding `packages/graph`, in a scratch folder of its own. */
export function scratchRepository() {
	const scratch = realpathSync.native(
		mkdtempSync(join(tmpdir(), "gbench-repo-")),
	);
	const main = join(scratch, "app");
	mkdirSync(join(main, "packages", "graph"), { recursive: true });
	git(main, "init", "-q", "-b", "main");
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
