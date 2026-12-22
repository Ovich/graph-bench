// T15b: one project a repository and folder, the records earlier builds kept per checkout gathered into it once.
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { carrySpend, countUnkept, spendingOf } from "../cost";
import { setCap } from "../cost/spending-cap";
import { folderHash } from "../lib/folder-hash";
import { scratchRepository } from "../lib/git-fixture";
import { Records } from ".";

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
			Records.gatherCheckouts(key, { home, clock }, carrySpend),
		open: (folder: string) => Records.open(folder, { home, clock }),
		/** A project as an earlier build left it: named by its own folder, its instance recorded, `dollars` spent on labs. */
		earlier(folder: string, runs: number, dollars: number, usedAt: number) {
			const records = Records.open(folder, { home, clock });
			setCap(records, 100, "ok", "2026-11-01T00:00:00.000Z");
			countUnkept(records, "labs", dollars);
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
			mkdirSync(join(homeOf(folder), "capture"), { recursive: true });
			writeFileSync(
				join(benchHome, "instances", `${folderHash(folder)}.json`),
				JSON.stringify({ folder, port: 1, secret: "s", pid: null }),
			);
			const at = new Date(usedAt);
			for (const file of readdirSync(homeOf(folder)))
				if (file.startsWith("records.sqlite"))
					utimesSync(join(homeOf(folder), file), at, at);
		},
	};
}

test("the client's checkouts: one project, the latest kept whole, every one's spend summed exactly, copies first, a second open does nothing", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome, homeOf, gather, open, earlier } = scratchHome(scratch);
	const [one, two] = [worktree("one"), worktree("two")];
	earlier(main, 1, 1.25, 1_000_000);
	earlier(one, 2, 2.5, 3_000_000);
	earlier(two, 3, 4, 2_000_000);
	const gathered = gather(main);
	expect(gathered).toEqual({
		kept: one,
		dropped: [two, main],
		copies: join(homeOf(main), "checkout-copies"),
	});
	expect(readdirSync(gathered?.copies as string).sort()).toEqual(
		[
			`app-${folderHash(main).slice(0, 8)}`,
			`app-${folderHash(main).slice(0, 8)}.sqlite`,
			`one-${folderHash(one).slice(0, 8)}.sqlite`,
			`two-${folderHash(two).slice(0, 8)}`,
			`two-${folderHash(two).slice(0, 8)}.sqlite`,
		].sort(),
	);
	const records = open(main);
	expect(records.runs.countOf("agent")).toBe(2);
	expect(spendingOf(records)?.spent.total).toBe(7.75);
	// the moved records name their own home now
	expect(records.labs.get("lab")?.folder).toBe(
		join(homeOf(main), "labs", "lab"),
	);
	records.close();
	// the checkouts' capture folders stay; their records and instance records go
	for (const folder of [one, two]) {
		expect(existsSync(join(homeOf(folder), "capture"))).toBe(true);
		expect(existsSync(join(homeOf(folder), "records.sqlite"))).toBe(false);
		expect(
			existsSync(join(benchHome, "instances", `${folderHash(folder)}.json`)),
		).toBe(false);
	}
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
