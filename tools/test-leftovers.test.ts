import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gitEnvironment } from "./git.mjs";
import { markRun, RUN_MARK } from "./run-mark.mjs";
import {
	leftoversIn,
	repositoryChanges,
	repositoryState,
	stopLeftovers,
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

test("a leftover carries the run's mark: not the run nor what started it (T43), not a console that ends with its process", () => {
	const table = tableOf([
		"7 1 0 pwsh C:/wt/sc-orch/drive.ps1",
		"100 7 5 node C:/wt/sc-orch/tools/e2e.mjs",
		// detached, the process that started it gone
		"101 999 9 bun C:/wt/sc-orch/apps/gbench/src/main.ts __serve-instance",
		"102 101 9 C:/Windows/System32/conhost.exe 0x4",
		// another's, in the same checkout, begun during the run
		"103 998 9 bun C:/wt/sc-orch/apps/gbench/src/main.ts __serve-instance",
	]);
	expect(
		leftoversIn(table, new Set([7, 100, 101, 102]), 100).map(({ pid }) => pid),
	).toEqual([101]);
});

/** Stays until stopped; its command line names this checkout. */
const STAYS = join(import.meta.dir, "fixtures", "stays.mjs");
const isAlive = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

test("a run stops the detached process it started, its starter ended; a stranger's of the same checkout, begun meanwhile, survives", async () => {
	const environment: Record<string, string | undefined> = { ...process.env };
	const mark = markRun(environment);
	// as a bench starts: through a step that has ended
	const startedBy = (env: Record<string, string | undefined>) =>
		Number(
			spawnSync(process.execPath, [STAYS, "detached"], {
				env,
				encoding: "utf8",
				windowsHide: true,
			}).stdout,
		);
	const own = startedBy(environment);
	const stranger = startedBy(process.env);
	try {
		expect([isAlive(own), isAlive(stranger)]).toEqual([true, true]);
		expect(stopLeftovers(mark)).toBe(1);
		for (let tries = 0; tries < 50 && isAlive(own); tries++)
			await Bun.sleep(100);
		expect([isAlive(own), isAlive(stranger)]).toEqual([false, true]);
		expect(stopLeftovers(mark)).toBe(0);
	} finally {
		for (const pid of [own, stranger]) if (isAlive(pid)) process.kill(pid);
	}
}, 60_000);

test("a run inside another carries both marks", () => {
	const environment: Record<string, string | undefined> = {};
	const outer = markRun(environment);
	const inner = markRun(environment);
	expect(environment[RUN_MARK]).toBe(`${outer}/${inner}`);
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
