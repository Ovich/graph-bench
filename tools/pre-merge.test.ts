// T41: a merge that would undo work the branch never saw is refused, naming the file and the commit; a clean one passes.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, undone } from "./pre-merge.mjs";

const tool = join(import.meta.dir, "pre-merge.mjs");
const as = ["-c", "user.email=t@t", "-c", "user.name=t"];

function commit(repo: string, files: Record<string, string>, why: string) {
	for (const [path, text] of Object.entries(files))
		writeFileSync(join(repo, path), text);
	git(repo, "add", "-A");
	git(repo, ...as, "commit", "-qm", why);
	return git(repo, "rev-parse", "HEAD").trim();
}

const premerge = (repo: string, branch: string) =>
	spawnSync("node", [tool, branch, "tip"], {
		cwd: repo,
		encoding: "utf8",
		windowsHide: true,
	});

test("a branch squashed onto a newer tip with its old tree is refused, the file and commit named; rebased well it passes", () => {
	const repo = mkdtempSync(join(tmpdir(), "gbench-pre-merge-"));
	git(repo, "init", "-q", "-b", "tip");
	commit(repo, { "a.ts": "one\n" }, "base");
	git(repo, "branch", "bad");
	git(repo, "branch", "good");
	const added = commit(repo, { "t4.ts": "their work\n" }, "T4");
	// 74243e23: the work done on the old base, then put on the tip with its old tree
	git(repo, "checkout", "-q", "bad");
	commit(repo, { "a.ts": "one\ntwo\n" }, "work");
	git(repo, "reset", "-q", "--soft", "tip");
	commit(repo, {}, "squashed");
	expect(undone(repo, "bad", "tip")).toEqual([
		{ file: "t4.ts", commits: [added.slice(0, 8)] },
	]);
	const refused = premerge(repo, "bad");
	expect(refused.status).toBe(1);
	expect(refused.stdout).toContain(
		`refused: t4.ts would lose what ${added.slice(0, 8)} added`,
	);
	// the same work rebased onto the tip
	git(repo, "checkout", "-q", "good");
	commit(repo, { "a.ts": "one\ntwo\n" }, "work");
	git(repo, ...as, "rebase", "-q", "tip");
	const clean = premerge(repo, "good");
	expect(clean.status).toBe(0);
	expect(clean.stdout).toContain("a.ts | 1 +");
	rmSync(repo, { recursive: true, force: true });
});
