// T15b: one project a repository and folder, the records earlier builds kept per checkout gathered into it once.
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { carrySpend, countUnkept, spendingOf } from "../cost";
import { setCap } from "../cost/spending-cap";
import { folderHash } from "../lib/folder-hash";
import { git, scratchRepository } from "../lib/git-fixture";
import { localTimeText } from "../lib/local-time";
import { Recording } from "../recording";
import { Records, SPENT_ON_DROPPED_KEY } from ".";

const clock = () => new Date("2026-12-01T00:00:00Z");

function scratchHome(scratch: string) {
	const home = join(scratch, "home");
	const benchHome = join(home, ".graph-bench");
	mkdirSync(join(benchHome, "instances"), { recursive: true });
	const homeOf = (folder: string) =>
		join(benchHome, "projects", folderHash(folder));
	return {
		benchHome,
		homeOf,
		gather: (key: string) =>
			Records.gatherCheckouts(
				key,
				{ home, clock },
				carrySpend,
				Recording.retireCaptureFolder,
			),
		open: (folder: string) => Records.open(folder, { home, clock }),
		/**
		 * A project as an earlier build left it: named by its own folder, its instance recorded (`pid` a bench still
		 * running), `dollars` spent on labs, `carried` from experiments an upgrade dropped.
		 */
		earlier(
			folder: string,
			runs: number,
			dollars: number,
			usedAt: number,
			{ pid = null as number | null, carried = 0 } = {},
		) {
			const records = Records.open(folder, { home, clock });
			setCap(records, 100, "ok", "2026-11-01T00:00:00.000Z");
			countUnkept(records, "labs", dollars);
			if (carried) records.meta.set(SPENT_ON_DROPPED_KEY, String(carried));
			for (let n = 1; n <= runs; n++)
				records.runs.create({
					graphId: "agent",
					name: `r${n}`,
					threadId: "t",
					runId: `${folder}-${n}`,
					startedBy: "graph-bench",
					byBench: true,
					worktree: folder,
					commit: "c",
				});
			records.labs.create({
				name: "lab",
				source: {} as never,
				folder: join(homeOf(folder), "labs", "lab"),
			});
			records.close();
			// the switch and hook.json its build left in its own capture folder
			mkdirSync(join(homeOf(folder), "capture"), { recursive: true });
			for (const file of ["recording", "hook.json"])
				writeFileSync(join(homeOf(folder), "capture", file), "{}");
			writeFileSync(
				join(benchHome, "instances", `${folderHash(folder)}.json`),
				JSON.stringify({ folder, port: 1, secret: "s", pid }),
			);
			const at = new Date(usedAt);
			for (const file of readdirSync(homeOf(folder)))
				if (file.startsWith("records.sqlite"))
					utimesSync(join(homeOf(folder), file), at, at);
		},
	};
}

test("the client's home: its repository's projects gathered by git's common dir, a running earlier bench waited on, every dollar summed to the last digit, the prefix-sharing repository untouched, a second start doing nothing", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome, homeOf, gather, open, earlier } = scratchHome(scratch);
	const [drafts, two] = [worktree("draft-fixtures"), worktree("two")];
	const graph = join(main, "packages", "graph");
	// another repository whose path starts with this one's (C:\JOBAPP and C:\JOBAPP-cv-editor)
	const editor = `${main}-cv-editor`;
	mkdirSync(editor);
	git(editor, "init", "-q");
	const spends = {
		main: 1.234567890123,
		graph: 0.000012345678,
		drafts: 3.5,
		two: 0.019283746501,
		carried: 0.987654321098,
	};
	earlier(main, 1, spends.main, 1_000_000);
	earlier(graph, 2, spends.graph, 2_000_000, { carried: spends.carried });
	earlier(drafts, 4, spends.drafts, 4_000_000);
	earlier(two, 3, spends.two, 3_000_000, { pid: process.pid });
	earlier(editor, 5, 9, 5_000_000, { pid: process.pid });
	writeFileSync(
		join(
			benchHome,
			"instances",
			`${folderHash(join(main, "apps", "api"))}.json`,
		),
		JSON.stringify({
			folder: join(main, "apps", "api"),
			port: 1,
			secret: "s",
			pid: null,
		}),
	);
	const editorBytes = () =>
		readFileSync(join(homeOf(editor), "records.sqlite")).toString("base64");
	const editorBefore = editorBytes();
	// a bench of the earlier build still runs on one: nothing moves, said
	expect(gather(main)).toEqual({
		waitingOn: [{ folder: two, pid: process.pid }],
	});
	expect(existsSync(join(homeOf(main), "checkout-copies"))).toBe(false);
	writeFileSync(
		join(benchHome, "instances", `${folderHash(two)}.json`),
		JSON.stringify({ folder: two, port: 1, secret: "s", pid: null }),
	);
	const sum = Object.values(spends).reduce((total, each) => total + each, 0);
	const gathered = gather(main);
	// the latest used kept whole
	expect(gathered).toEqual({
		kept: drafts,
		dropped: [two, graph, main],
		copies: join(homeOf(main), "checkout-copies"),
	});
	expect(
		readdirSync(join(homeOf(main), "checkout-copies")).filter((name) =>
			name.endsWith(".sqlite"),
		),
	).toHaveLength(4);
	const records = open(main);
	expect(records.runs.countOf("agent")).toBe(4);
	expect(spendingOf(records)?.spent.total).toBeCloseTo(sum, 12);
	// the moved records name their own home now
	expect(records.labs.get("lab")?.folder).toBe(
		join(homeOf(main), "labs", "lab"),
	);
	records.close();
	// T56: what it did kept in the project's home, said by the first reader only
	expect(Records.takeGatheredLine(homeOf(main))).toBe(
		`records of 4 checkouts gathered into this project on ${localTimeText(clock().toISOString())}: draft-fixtures kept, two, graph, ${basename(main)} dropped (their spend counted on it); copies in ${join(homeOf(main), "checkout-copies")}`,
	);
	expect(Records.takeGatheredLine(homeOf(main))).toBeUndefined();
	// the checkouts' capture folders stay, retired (no switch, no hook.json); their records and instance records go
	for (const folder of [drafts, two, graph]) {
		expect(readdirSync(join(homeOf(folder), "capture"))).toEqual([]);
		expect(existsSync(join(homeOf(folder), "records.sqlite"))).toBe(false);
		expect(
			existsSync(join(benchHome, "instances", `${folderHash(folder)}.json`)),
		).toBe(false);
	}
	expect(editorBytes()).toBe(editorBefore);
	expect(
		existsSync(join(benchHome, "instances", `${folderHash(editor)}.json`)),
	).toBe(true);
	expect(gather(main)).toBeUndefined();
});

test("one checkout with records moves whole; a repository with two servers stays two", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { homeOf, gather, open, earlier } = scratchHome(scratch);
	const one = worktree("one");
	const [a, b] = ["a", "b"].map((name) => join(main, "packages", name)) as [
		string,
		string,
	];
	const oneA = join(one, "packages", "a");
	for (const folder of [a, b, oneA]) mkdirSync(folder, { recursive: true });
	earlier(oneA, 2, 1, 1_000_000);
	earlier(b, 1, 3, 1_000_000);
	expect(Records.keyOf(oneA)).toBe(a);
	expect(gather(a)).toEqual({
		kept: oneA,
		dropped: [],
		copies: join(homeOf(a), "checkout-copies"),
	});
	const records = open(a);
	expect(records.runs.countOf("agent")).toBe(2);
	expect(spendingOf(records)?.spent.total).toBe(1);
	records.close();
	// the other server's project is left whole
	expect(gather(b)).toBeUndefined();
	const other = open(b);
	expect(other.runs.countOf("agent")).toBe(1);
	other.close();
});
