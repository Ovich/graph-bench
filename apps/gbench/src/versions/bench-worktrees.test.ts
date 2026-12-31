// T96 #7: removing the bench's own worktree drops its record alone, never a repo-wide prune that would drop the person's
// worktrees whose folders are out of reach (a drive unmounted).

import { expect, test } from "bun:test";
import { renameSync } from "node:fs";
import { join } from "node:path";
import { git, scratchRepository } from "../lib/git-fixture";
import { placeCommit, removeBenchWorktree } from "./bench-worktrees";
import { VersionRefused } from "./reading/version-refused";

test("the bench's worktree goes with its record; the person's worktree on an unmounted drive keeps its record", () => {
	const repo = scratchRepository();
	const persons = repo.worktree("persons");
	const bench = repo.worktree("bench");
	// the person's drive unmounted: the folder out of reach, its record still in the repository
	renameSync(persons, `${persons}-away`);
	removeBenchWorktree(repo.main, bench);
	const listed = git(repo.main, "worktree", "list", "--porcelain");
	expect(listed).not.toMatch(/^worktree .*\/bench$/m);
	expect(listed).toMatch(/^worktree .*\/persons$/m);
	renameSync(`${persons}-away`, persons);
	expect(git(persons, "rev-parse", "--abbrev-ref", "HEAD")).toBe("persons");
});

test("T114 R4: a commit git cannot place says the fix line with its paths quoted, a space in one never splitting it", async () => {
	const repo = scratchRepository();
	const path = join(repo.main, "..", "bench wt");
	const refused = await placeCommit(repo.main, path, "0".repeat(40)).catch(
		(error: unknown) => error,
	);
	expect(refused).toBeInstanceOf(VersionRefused);
	const [line] = (refused as VersionRefused).next;
	expect(line).toEndWith(`worktree remove --force '${path}'`);
}, 20_000);
