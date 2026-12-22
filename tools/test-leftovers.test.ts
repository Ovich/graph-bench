import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitEnvironment } from "./git.mjs";
import {
	leftoversIn,
	repositoryChanges,
	repositoryState,
} from "./test-leftovers.mjs";

/** A process table as `pid ppid startedMs command` lines. */
const tableOf = (lines: string[]) =>
	lines.map((line) => {
		const [pid, ppid, startedMs, ...command] = line.split(" ");
		return {
			pid: Number(pid),
			ppid: Number(ppid),
			startedMs: Number(startedMs),
			command: command.join(" "),
		};
	});

const since = 10_000;
const run = 100;
const listing = tableOf([
	"1 0 0 shell",
	`${run} 1 ${since} node tools/test-leftovers.mjs bun test`,
	// the run's own child, then a detached one whose parent is gone
	`101 ${run} ${since + 5} bun C:\\wt\\sc-orch\\apps\\gbench\\src\\main.ts __serve`,
	`102 999 ${since + 9} node C:/wt/sc-orch/examples/anthropic-stub/anthropic-stub.mjs 47807`,
	// a sibling folder sharing the prefix, and another seat's process under a shell older than the run
	`103 ${run} ${since + 9} git worktree add C:/wt/sc-orch2`,
	`2 0 0 another shell`,
	`104 2 ${since + 9} bun C:/wt/sc-orch/apps/gbench/src/main.ts doctor`,
	// a POSIX orphan: its shell's parent ended, it is reparented to init (T81)
	`106 1 ${since + 9} /bin/sh -c "bun" "C:/wt/sc-orch/apps/gbench/src/versions/fixtures/fake-agent-server.ts" 44517 warming`,
	// started before the run
	`105 1 ${since - 5000} node C:/wt/sc-orch/tools/e2e.mjs`,
]);

test("a leftover names the checkout as a whole path, started since the run, from the run or with its line lost (an orphan reparented to init, T81)", () => {
	expect(
		leftoversIn(listing, since, "C:\\wt\\sc-orch", run).map(({ pid }) => pid),
	).toEqual([101, 102, 106]);
});

test("the run's own ancestors are never leftovers, though started just before it and naming the checkout (T43)", () => {
	const driver = tableOf([
		`7 1 ${since - 500} pwsh C:/wt/sc-orch/tools/capped-run.ps1`,
		`8 7 ${since - 200} bash C:/wt/sc-orch/drive.sh`,
		`${run} 8 ${since} node C:/wt/sc-orch/tools/e2e.mjs`,
		`101 ${run} ${since + 5} bun C:/wt/sc-orch/apps/gbench/src/main.ts __serve`,
	]);
	expect(
		leftoversIn(driver, since, "C:\\wt\\sc-orch", run).map(({ pid }) => pid),
	).toEqual([101]);
});

test("the guard names a shared repository made bare and a main checkout moved, as a git init under an inherited GIT_DIR does (T35)", () => {
	const scratch = mkdtempSync(join(tmpdir(), "gbench-guard-"));
	const main = join(scratch, "main");
	// each git unpinned, then given what a call asks: one is handed a GIT_DIR, as git bisect run would
	const git = (cwd: string, pinned: NodeJS.ProcessEnv, ...words: string[]) =>
		spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...words], {
			cwd,
			env: { ...gitEnvironment(), ...pinned },
			encoding: "utf8",
			windowsHide: true,
		});
	const env = {};
	mkdirSync(main);
	git(main, env, "init", "-q", "-b", "main");
	git(main, env, "commit", "-q", "--allow-empty", "-m", "one");
	git(main, env, "worktree", "add", "-q", "-b", "seat", join(scratch, "seat"));
	const seat = join(scratch, "seat");
	const before = repositoryState(seat);
	expect(before.bare).toBe("false");
	expect(repositoryChanges(before, repositoryState(seat))).toEqual([]);
	// what git bisect run hands a test: the seat's GIT_DIR, and a test's git init in a folder of its own
	const gitDir = git(
		seat,
		env,
		"rev-parse",
		"--absolute-git-dir",
	).stdout.trim();
	const own = join(scratch, "own");
	mkdirSync(own);
	git(own, { ...env, GIT_DIR: gitDir }, "init", "-q");
	git(
		main,
		env,
		"--git-dir",
		join(main, ".git"),
		"symbolic-ref",
		"HEAD",
		"refs/heads/seat",
	);
	const changed = repositoryChanges(before, repositoryState(seat));
	expect(changed[0]).toContain("core.bare");
	expect(changed[0]).toContain("false → true");
	expect(changed[1]).toBe(
		'the main checkout\'s HEAD went "ref: refs/heads/main" → "ref: refs/heads/seat"',
	);
});
