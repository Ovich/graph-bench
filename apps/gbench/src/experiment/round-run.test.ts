// sequential-testing §2.4 (SQ5a): `try` runs a version's round wave by wave, the quick look first; after each wave but the
// last, a version that can no longer read better stops, its later waves never sent. `--quick` stops after wave 0, a later
// try going on from it; `--full` never stops early.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { EXIT } from "@graph-bench/contracts";
import type { ExperimentRecord } from "../records";
import { type Shop, shopWith } from "./shop.fixture";

/** Never names the day first: the original, which does, wins every pair on "says when"; as kind, its length as fine. */
const WORSE = "thank you, it comes soon";
const BETTER = "Monday it comes, thank you";

const experimentOf = (shop: Shop) =>
	shop.records.experiments.get(1) as ExperimentRecord;

/** The version tried last, by name. */
const triedLast = (shop: Shop) =>
	experimentOf(shop).setup.versions.at(-1) as string;

/** The replays sent of a version, by id. */
const sentOf = (shop: Shop, version: string) =>
	shop.sent.filter((id) => id.split("/")[2] === version);

/** The worked conversations of each wave, 1…n, as the plan holds them. */
const wavesOf = (shop: Shop) =>
	experimentOf(shop).setup.waves?.conversations ?? [];

/** The pairwise items handed to the judges in these files. */
const pairItemsIn = (files: readonly string[]) =>
	files.reduce(
		(sum, file) =>
			sum +
			(readFileSync(file, "utf8").match(/^p-[0-9a-f]{8}$/gm) ?? []).length,
		0,
	);

/** 12 conversations of 3 cases each: 6 worked on, in waves of 3 and 3; 6 held back. */
async function started(): Promise<Shop> {
	const shop = shopWith({
		conversations: 36,
		threadOf: (n) => `thread-${Math.ceil(n / 3)}`,
	});
	await shop.judged(shop.start());
	return shop;
}

test("SQ5a: a version that can't win stops after the deciding wave, exit 0; its later waves are never sent", async () => {
	const shop = await started();
	const waves = wavesOf(shop);
	expect(waves.map((wave) => wave.length)).toEqual([3, 3]);
	const answer = await shop.judged(shop.tryIt(shop.worktree("a", WORSE)));
	const name = triedLast(shop);
	expect(answer.exit).toBe(EXIT.done);
	const round = experimentOf(shop).setup.rounds?.[name];
	expect(round?.stopped).toMatchObject({ afterWave: 1, why: "futility" });
	expect(round?.done.map((each) => each.wave)).toEqual([0, 1]);
	// the quick look's 6, then wave 1's 3 conversations' 9 cases filled to 3, the quick look's 3 reused
	expect(sentOf(shop, name)).toHaveLength(6 + 9 * 3 - 3);
	expect(answer.text).toContain("better out of reach after wave 1");
	expect(answer.next).toEqual([
		"stopped: better out of reach · commit a new idea, then gbench try",
		`gbench show ${name} --not-won`,
	]);
	// held back untouched
	const { test: heldBack = [] } = experimentOf(shop).setup.cases;
	expect(heldBack.length).toBeGreaterThan(0);
	expect(
		sentOf(shop, name).filter((id) =>
			heldBack.includes(id.split("/")[1] as string),
		),
	).toEqual([]);
});

test("SQ5a: --full judges every wave past the one that put better out of reach, and says when it was", async () => {
	const shop = await started();
	const answer = await shop.judged(
		shop.tryIt(shop.worktree("a", WORSE), { full: true }),
	);
	const name = triedLast(shop);
	expect(answer.exit).toBe(EXIT.done);
	const round = experimentOf(shop).setup.rounds?.[name];
	expect(round?.stopped).toBeUndefined();
	expect(round?.outOfReachAfter).toBe(1);
	expect(round?.tries).toEqual([
		expect.objectContaining({ full: true, endedAt: expect.any(String) }),
	]);
	expect(round?.done.map((each) => each.wave)).toEqual([0, 1, 2]);
	expect(sentOf(shop, name)).toHaveLength(18 * 3);
	expect(answer.text).toContain(
		"--full: no early stop; better was out of reach after wave 1",
	);
});

test("SQ5a: T143 inside waves: each pair goes to the judges once over the round, whatever wave draws it again", async () => {
	const shop = await started();
	const line = shop.tryIt(shop.worktree("a", BETTER));
	const [answer, files] = await Promise.all([line, shop.judging()]);
	const name = triedLast(shop);
	expect(answer.exit).toBe(EXIT.done);
	expect(experimentOf(shop).setup.rounds?.[name]?.stopped).toBeUndefined();
	// 54 pairs, both orders, two pairwise questions; the parent is the original, drawn no second time
	expect(pairItemsIn(files)).toBe(54 * 2 * 2);
});

test("SQ5a: a version that wins runs every wave and reads its verdict on them all", async () => {
	const shop = await started();
	const answer = await shop.judged(shop.tryIt(shop.worktree("a", BETTER)));
	const name = triedLast(shop);
	const round = experimentOf(shop).setup.rounds?.[name];
	expect(round?.done.map((each) => each.wave)).toEqual([0, 1, 2]);
	const last = shop.records.comparisons.get(
		round?.done.at(-1)?.comparison ?? 0,
	);
	expect(last?.setup.wave).toMatchObject({ k: 2, of: 2, complete: true });
	expect(answer.text).toContain("better");
	expect(sentOf(shop, name)).toHaveLength(54);
});

test("SQ5a: --quick stops after the quick look; a later try goes on from it, replaying nothing twice", async () => {
	const shop = await started();
	const made = shop.worktree("a", BETTER);
	const quick = await shop.judged(shop.tryIt(made, { quick: true }));
	const name = triedLast(shop);
	expect(quick.exit).toBe(EXIT.done);
	expect(sentOf(shop, name)).toHaveLength(6);
	expect(quick.text).toContain("quick look");
	const after = experimentOf(shop).setup.rounds?.[name];
	expect(after?.done.map((each) => each.wave)).toEqual([0]);
	expect(after?.stopped).toBeUndefined();
	await shop.judged(shop.tryIt(name));
	const sent = sentOf(shop, name);
	expect(sent).toHaveLength(54);
	expect(new Set(sent).size).toBe(54);
	const round = experimentOf(shop).setup.rounds?.[name];
	expect(round?.done.map((each) => [each.wave, each.round])).toEqual([
		[0, 1],
		[1, 2],
		[2, 2],
	]);
	expect(round?.tries).toEqual([
		expect.objectContaining({ quick: true }),
		expect.not.objectContaining({ quick: true }),
	]);
});

test("SQ5a: the waves are the plan's, unchanged by any try; an experiment without one is planned at its first try", async () => {
	const shop = await started();
	const plan = wavesOf(shop);
	const { setup } = experimentOf(shop);
	const { waves: _, ...older } = setup;
	shop.records.experiments.setup(1, older);
	await shop.judged(shop.tryIt(shop.worktree("a", WORSE)));
	expect(wavesOf(shop)).toEqual(plan);
	await shop.judged(shop.tryIt(shop.worktree("b", BETTER)));
	expect(wavesOf(shop)).toEqual(plan);
});

test("SQ5a: refused: --quick with --full, --quick with --until replays; nothing sent", async () => {
	const shop = await started();
	const made = shop.worktree("a", BETTER);
	const before = shop.sent.length;
	const both = await shop.tryIt(made, { quick: true, full: true });
	expect(both.exit).toBe(EXIT.refused);
	const untilReplays = await shop.tryIt(made, {
		quick: true,
		until: "replays",
	});
	expect(untilReplays.exit).toBe(EXIT.refused);
	expect(shop.sent.length).toBe(before);
});

test("SQ5a: a stopped version tried again plainly sends nothing and says its stop; --until replays is refused alike; --full continues it", async () => {
	const shop = await started();
	const made = shop.worktree("a", WORSE);
	await shop.judged(shop.tryIt(made));
	const name = triedLast(shop);
	const sent = sentOf(shop, name).length;
	const drawn = shop.records.comparisons.of(1).length;
	const again = await shop.tryIt(name);
	expect(again.exit).toBe(EXIT.done);
	expect(again.text).toContain("better out of reach after wave 1");
	expect(again.next).not.toContain(`gbench try ${name}`);
	const replaysOnly = await shop.tryIt(name, { until: "replays" });
	expect(replaysOnly.exit).toBe(EXIT.done);
	expect(replaysOnly.text).toContain("better out of reach after wave 1");
	expect(sentOf(shop, name)).toHaveLength(sent);
	expect(shop.records.comparisons.of(1)).toHaveLength(drawn);
	const full = await shop.judged(shop.tryIt(name, { full: true }));
	expect(full.exit).toBe(EXIT.done);
	expect(sentOf(shop, name)).toHaveLength(54);
	const round = experimentOf(shop).setup.rounds?.[name];
	expect(round?.continuedFull).toBe(true);
	expect(round?.stopped).toMatchObject({ afterWave: 1 });
	expect(round?.done.map((each) => [each.wave, each.round])).toEqual([
		[0, 1],
		[1, 1],
		[2, 2],
	]);
});

test("SQ5a: the budget is asked before each wave: one it can't pay is refused, exit 2, before anything of it is sent", async () => {
	const shop = await started();
	const { spendingOf } = await import("../cost");
	const { setCap } = await import("../cost/spending-cap");
	const spent = spendingOf(shop.records)?.spent.total ?? 0;
	// the quick look's 6 replays at $0.01, not wave 1's 24 more
	setCap(shop.records, spent + 0.1, "go on", new Date().toISOString());
	const answer = await shop.judged(shop.tryIt(shop.worktree("a", BETTER)));
	const name = triedLast(shop);
	expect(answer.exit).toBe(EXIT.refused);
	expect(answer.next[0]).toStartWith("gbench budget ");
	expect(sentOf(shop, name)).toHaveLength(6);
	expect(
		experimentOf(shop).setup.rounds?.[name]?.done.map((each) => each.wave),
	).toEqual([0]);
});

test("SQ5a: better out of reach before wave 0: a plain try sends nothing; --quick and --full go on", async () => {
	const shop = shopWith({ conversations: 5 });
	await shop.judged(shop.start());
	const made = shop.worktree("a", BETTER);
	const before = shop.sent.length;
	const stopped = await shop.tryIt(made);
	expect(stopped.exit).toBe(EXIT.done);
	expect(stopped.text).toContain(
		"better out of reach: 5 conversations, a result needs 6",
	);
	expect(stopped.next).toEqual([
		"stopped: better out of reach · commit a new idea, then gbench try",
		"gbench show v1",
	]);
	expect(shop.sent).toHaveLength(before);
	const quick = await shop.judged(shop.tryIt(made, { quick: true }));
	expect(quick.exit).toBe(EXIT.done);
	expect(sentOf(shop, "v1")).toHaveLength(5);
	await shop.judged(shop.tryIt("v1", { full: true }));
	expect(sentOf(shop, "v1")).toHaveLength(15);
});
