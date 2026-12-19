// One project per repository: the main checkout found from any folder of any checkout, from git's files alone.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, scratchRepository } from "./git-fixture";
import { branchOf, checkoutOf, mainFolderOf } from "./repository";

test("a worktree's folder is the same folder of the main checkout, there or not", () => {
	const { main, worktree } = scratchRepository();
	const linked = worktree("feature");
	expect(mainFolderOf(linked)).toBe(main);
	expect(mainFolderOf(join(linked, "packages", "graph"))).toBe(
		join(main, "packages", "graph"),
	);
	expect(mainFolderOf(join(linked, "only", "here"))).toBe(
		join(main, "only", "here"),
	);
	expect(mainFolderOf(join(main, "packages"))).toBe(join(main, "packages"));
});

test("a folder outside git is itself", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-nogit-"));
	expect(checkoutOf(folder)).toBeUndefined();
	expect(mainFolderOf(folder)).toBe(folder);
	expect(branchOf(folder)).toBeUndefined();
});

test("a bare repository has no main checkout: each worktree is itself, named .git or not", () => {
	for (const name of ["app.git", ".git"]) {
		const { scratch, main } = scratchRepository();
		const bare = join(scratch, "bare", name);
		mkdirSync(join(scratch, "bare"));
		git(scratch, "clone", "-q", "--bare", main, bare);
		const linked = join(scratch, "linked");
		git(bare, "worktree", "add", "-q", linked, "main");
		expect(checkoutOf(linked)?.main).toBeUndefined();
		expect(mainFolderOf(linked)).toBe(linked);
	}
});

test("a worktree git has pruned is itself", () => {
	const { main, worktree } = scratchRepository();
	const linked = worktree("pruned");
	rmSync(join(main, ".git", "worktrees", "pruned"), { recursive: true });
	expect(mainFolderOf(linked)).toBe(linked);
});

test("the branch checked out; none when detached", () => {
	const { main, worktree } = scratchRepository();
	const linked = worktree("feature");
	expect(branchOf(main)).toBe("main");
	expect(branchOf(join(linked, "packages"))).toBe("feature");
	git(linked, "checkout", "-q", "--detach");
	expect(branchOf(linked)).toBeUndefined();
});
