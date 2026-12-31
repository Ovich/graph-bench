// `gbench try original --reset`: a rehearsal's loop, the original run again from nothing once its cases or inputs changed.
import { expect, setDefaultTimeout, test } from "bun:test";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { ExperimentRecord } from "../records";
import { caseVerb } from "./case-verb";
import { stateOf } from "./reading/experiment-state";
import { Overview } from "./reading/overview";
import { FILE, listOf, type Shop, shopWith } from "./shop.fixture";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers } from "./version-numbers";

// git runs several times a version
setDefaultTimeout(30_000);

const SOON = "Monday it comes, thank you";

const typed = (
	shop: Shop,
	word: string,
	flags: Record<string, string | boolean> = {},
): Promise<VerbAnswer> =>
	inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
		verb: "try",
		args: [word],
		typed: word,
		flags,
		folder: shop.folder,
	});

const openIn = (shop: Shop) =>
	shop.records.experiments.get(1) as ExperimentRecord;

test("the original alone is reset: nothing it had counts, what it cost does, and it runs again from new replays; not once a version is measured from it", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(typed(shop, "original", { cases: "2" }));
	const heldOf = () => shop.records.experiments.held(1);
	const first = heldOf();
	expect(first.length).toBeGreaterThan(0);
	expect(shop.records.comparisons.of(1)).toHaveLength(1);
	const { spent } = stateOf(shop.records, openIn(shop));
	const over = await typed(shop, "original", { reset: true });
	expect(over).toMatchObject({
		exit: EXIT.done,
		next: ["gbench try original --cases 'r1,r2' --replays 3"],
	});
	expect(over.text).toContain("the original is reset");
	expect(heldOf()).toEqual([]);
	expect(shop.records.comparisons.of(1)).toEqual([]);
	expect(stateOf(shop.records, openIn(shop)).spent).toBe(spent);
	expect(
		Overview.of(shop.records).experiments[0]?.versions[0]?.stands ?? [],
	).not.toContain("judged");
	const again = await shop.judged(typed(shop, "original", { cases: "2" }));
	expect(again.exit).toBe(EXIT.done);
	const ids = new Set(first.map(({ sampleId }) => sampleId));
	expect(heldOf()).toHaveLength(first.length);
	expect(heldOf().some(({ sampleId }) => ids.has(sampleId))).toBe(false);
	expect(shop.records.comparisons.of(1)).toHaveLength(1);
	await shop.judged(typed(shop, shop.worktree("a", SOON), { cases: "2" }));
	const refused = await typed(shop, "original", { reset: true });
	expect(refused.text).toContain("v1 is measured from the original: it stays");
	expect(heldOf().length).toBeGreaterThan(0);
});

test("a rehearsal, loop after loop: a question changed is judged again with nothing sent, on the cases it ran on; a case's input changed once it is reset; then the whole list", async () => {
	const shop = shopWith({ conversations: 6 });
	await shop.start();
	const part = { cases: "r1,r2", replays: "2" };
	await shop.judged(typed(shop, "original", part));
	expect(shop.sent).toHaveLength(4);

	// a question's words: judged again, on those two cases alone
	shop.write(FILE.replace("tells the customer sooner", "says earlier"));
	const reworded = await shop.judged(typed(shop, "original", part));
	expect(reworded.exit).toBe(EXIT.done);
	expect(shop.sent).toHaveLength(4);
	// reworked in place: one rubric, and what was judged before it is read by its address alone
	expect(shop.records.experiments.get(1)?.setup.rubrics?.length ?? 1).toBe(1);
	expect(shop.records.comparisons.of(1)).toHaveLength(1);
	const [first] = shop.records.comparisons.ofEver(1);
	expect(Compare.stateOf(shop.records, first?.n ?? 0)?.verdicts).not.toEqual(
		[],
	);
	const last = shop.records.comparisons.of(1).at(-1);
	expect(
		last?.setup.files.map(({ path }) => /kind-1/.test(path)),
	).not.toContain(true);
	expect(last?.setup.pairs.map((pair) => pair.case).sort()).toEqual([
		"r1",
		"r2",
	]);
	expect(Compare.waitingFiles(shop.records, last as never)).toEqual([]);

	// a case's input: held to its run while its replays count, free once they do not
	shop.record(1);
	const naming = () =>
		caseVerb(shop.context, {
			verb: "case",
			args: ["r1", "shop/r7"],
			flags: {},
			folder: shop.folder,
		});
	shop.write(
		FILE.replace(
			"  cases: {}\n",
			listOf(["r1", "r2", "r3", "r4", "r5", "r6"]).replace(
				", run: shop/r1",
				"",
			),
		),
	);
	expect((await naming()).text).toContain("the original in exp:1 ran on it");
	expect((await typed(shop, "original", { reset: true })).exit).toBe(EXIT.done);
	expect((await naming()).exit).toBe(EXIT.done);
	expect(shop.records.cases.get(1, "r1")?.sourceRun).toBe("r7");
	await shop.judged(typed(shop, "original", part));
	expect(shop.sent).toHaveLength(8);

	// approved: the whole list, on what it has, or from new replays
	const whole = await shop.judged(
		typed(shop, "original", { cases: "all", replays: "2" }),
	);
	expect(whole.exit).toBe(EXIT.done);
	expect(shop.sent).toHaveLength(16);
	expect(new Set(shop.sent).size).toBe(16);

	// a later experiment takes those that count, never one set aside
	const count = shop.records.experiments
		.held(1)
		.map(({ sampleId }) => sampleId);
	await shop.finish();
	const next = shop.path.replace("experiment.yaml", "next.yaml");
	shop.write(
		FILE.replace(
			"  cases: {}\n",
			listOf(["r1", "r2", "r3", "r4", "r5", "r6"]).replace(
				", run: shop/r1",
				"",
			),
		),
		next,
	);
	await shop.start({}, next);
	const later = shop.records.experiments.list()[0]?.n ?? 0;
	expect(later).toBe(2);
	await shop.judged(typed(shop, "original", part));
	const taken = shop.records.experiments
		.held(2)
		.map(({ sampleId }) => sampleId);
	expect(taken).toHaveLength(4);
	expect(taken.every((id) => count.includes(id))).toBe(true);
});

test("reset, ended, and another opened on the same cases: the replays set aside don't come back, those an earlier experiment made among them", async () => {
	const shop = shopWith({ conversations: 3 });
	const part = { cases: "all", replays: "2" };
	const fileOf = (name: string) => {
		const path = shop.path.replace("experiment.yaml", `${name}.yaml`);
		shop.write(FILE, path);
		return path;
	};
	const idsOf = (n: number) =>
		shop.records.experiments.held(n).map(({ sampleId }) => sampleId);
	await shop.start();
	await shop.judged(typed(shop, "original", part));
	const first = idsOf(1);
	expect(first).toHaveLength(6);
	await shop.finish();
	await shop.start({}, fileOf("second"));
	await shop.judged(typed(shop, "original", part));
	expect(idsOf(2).sort()).toEqual([...first].sort());
	expect((await typed(shop, "original", { reset: true })).exit).toBe(EXIT.done);
	expect((await shop.finish()).exit).toBe(EXIT.done);
	await shop.start({}, fileOf("third"));
	expect(shop.records.experiments.running()?.n).toBe(3);
	const sent = shop.sent.length;
	await shop.judged(typed(shop, "original", part));
	expect(shop.sent.length - sent).toBe(6);
	expect(idsOf(3).some((id) => first.includes(id))).toBe(false);
});
