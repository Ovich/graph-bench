// T96 #7: removing the bench's own worktree drops its record alone, never a repo-wide prune that would drop the person's
// worktrees whose folders are out of reach (a drive unmounted).
import { expect, test } from "bun:test";
import { renameSync } from "node:fs";
import { git, scratchRepository } from "../lib/git-fixture";
import { removeBenchWorktree } from "./version-git";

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
