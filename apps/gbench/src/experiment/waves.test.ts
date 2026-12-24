// A version tried in waves: some cases first, more when somebody asks for more. Nothing is sent twice, and one comparison
// grows over all of it.
import { afterEach, expect, test } from "bun:test";
import { Compare } from "../compare";
import type { Records } from "../records";
import { casesThere, casesTyped } from "./cases-picked";
import { Overview } from "./overview";
import { type Shop, shopWith } from "./shop.fixture";
import { verdictOf } from "./verdict";
import { addedByWave, casesAskedOf, pickedOf } from "./waves";

const open: Shop[] = [];
const shopOf = (made?: Parameters<typeof shopWith>[0]) => {
	const shop = shopWith(made);
	open.push(shop);
	return shop;
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

const sooner = "thank you, Monday it comes";
const experimentOf = (records: Records) => {
	const [found] = records.experiments.list();
	if (!found) throw new Error("no experiment");
	return found;
};
/** The replays sent of a version, by case. */
const sentOf = ({ sent }: Shop, version: string) =>
	Map.groupBy(
		sent.filter((id) => id.split("/")[2] === version),
		(id) => id.split("/")[1] as string,
	);
const judgmentsIn = ({ records }: Shop, a: string, b: string) => {
	const its = Compare.notOutgrown(
		records.comparisons.of(experimentOf(records).n),
	).filter(({ setup }) => setup.a === a && setup.b === b);
	return its.map(({ n, setup }) => ({
		n,
		cases: new Set(setup.pairs.map((pair) => pair.case)).size,
		pairs: setup.pairs.length,
		asked: setup.files
			.filter((file) => !file.reused)
			.reduce((sum, file) => sum + file.items.length, 0),
	}));
};

test("what --cases takes: a count, names, a tag, all; nothing else", () => {
	expect(casesTyped("8")).toBe(8);
	expect(casesTyped("all")).toBe("all");
	expect(casesTyped("r4, r12")).toEqual(["r4", "r12"]);
	expect(casesTyped("domain:hotel")).toEqual(["domain:hotel"]);
	expect(casesTyped("0")).toBeUndefined();
	expect(casesTyped(" , ")).toBeUndefined();
});

test("start opens the experiment, nothing replayed; a try with no case said and none used asks for a number", async () => {
	const shop = shopOf();
	const started = await shop.start();
	expect(started.exit).toBe(0);
	expect(shop.sent).toEqual([]);
	expect(started.text).toContain("nothing replayed yet");
	const v1 = shop.worktree("v1", sooner);
	const asked = await shop.tryIt(v1, { cases: undefined as never });
	expect(asked.exit).toBe(2);
	expect(asked.text).toContain(
		"on how many cases? 12 recorded cases of shop/write: --cases <n>",
	);
	expect(shop.sent).toEqual([]);
	expect(experimentOf(shop.records).setup.versions).toEqual(["original"]);
});

test("5 cases, then 10: nothing sent or judged twice, one comparison over all of it, the noise band grown with it", async () => {
	const shop = shopOf();
	await shop.start();
	const v1 = shop.worktree("v1", sooner);
	const first = await shop.judged(shop.tryIt(v1, { cases: "5" }));
	expect(first.exit).toBe(0);
	expect(shop.sent).toHaveLength(2 * 5 * 3);
	const [before] = judgmentsIn(shop, "original", "v1");
	expect(before).toMatchObject({ cases: 5, pairs: 15 });
	expect(first.text).toContain("  says when: 15 replays better, 0 worse");
	// five conversations settle nothing: the original is not judged against itself yet
	expect(judgmentsIn(shop, "original", "original")).toEqual([]);

	const second = await shop.judged(shop.tryIt("v1", { cases: "10" }));
	expect(second.text).toContain("on 10 cases, 3 replays, against the original");
	expect(second.text).toContain("better        says when: 10 of 10 cases up");
	expect(new Set(shop.sent).size).toBe(shop.sent.length);
	expect(shop.sent).toHaveLength(2 * 10 * 3);
	const [after, ...others] = judgmentsIn(shop, "original", "v1");
	expect(others).toEqual([]);
	// what the first wave's judges answered stands: only the five new cases are judged
	expect(after).toMatchObject({ cases: 10, pairs: 30, asked: before?.asked });
	const [band] = judgmentsIn(shop, "original", "original");
	expect(band).toMatchObject({ cases: 10, pairs: 10 });
	const { setup } = experimentOf(shop.records);
	expect(addedByWave(setup, "v1").map((each) => each.length)).toEqual([5, 5]);
	const comparison = shop.records.comparisons.get(after?.n ?? 0);
	expect(comparison?.setup.judging).toBeUndefined();
	expect(comparison?.setup.confidence).toBe(0.95);

	// the same line once more: nothing to do
	await shop.judged(shop.tryIt("v1", { cases: "10" }));
	expect(shop.sent).toHaveLength(60);
	expect(addedByWave(experimentOf(shop.records).setup, "v1")).toHaveLength(2);
}, 20_000);

test("the page: a wave each, the progress of each, one comparison", async () => {
	const shop = shopOf();
	await shop.start();
	const v1 = shop.worktree("v1", sooner);
	await shop.judged(shop.tryIt(v1, { cases: "2" }));
	const versionNow = () => {
		const [shown] = Overview.experimentsOf(shop.records);
		return {
			shown,
			version: shown?.versions.find(({ name }) => name === "v1"),
		};
	};
	expect(versionNow().version?.waves).toBeUndefined();
	await shop.judged(shop.tryIt("v1", { cases: "3" }));
	const { shown, version } = versionNow();
	expect(version?.waves?.map((each) => each.length)).toEqual([2, 1]);
	const by = Object.fromEntries(
		(version?.stage?.times ?? []).map(({ at, waves }) => [at, waves]),
	);
	expect(by[1]).toEqual([
		{ done: 6, of: 6 },
		{ done: 3, of: 3 },
	]);
	expect(by[2]).toEqual(by[1]);
	expect(by[3]?.map(({ done, of }) => done === of && of > 0)).toEqual([
		true,
		true,
	]);
	expect(shown?.comparisons).toHaveLength(1);
	expect(shown?.cases).toBe(3);
}, 20_000);

test("names, then a number: the names exactly, then so many in all, those used first; the answer says which were picked", async () => {
	const shop = shopOf();
	await shop.start();
	const v1 = shop.worktree("v1", sooner);
	const { order } = casesThere(shop.context, experimentOf(shop.records));
	const late = order.slice(-2);
	const named = await shop.judged(shop.tryIt(v1, { cases: late.join(",") }));
	expect([...sentOf(shop, "v1").keys()].sort()).toEqual([...late].sort());
	expect(named.text).toContain(
		` · on ${late.join(", ")}, picked, 3 replays, against the original`,
	);
	await shop.judged(shop.tryIt("v1", { cases: "4" }));
	const { setup } = experimentOf(shop.records);
	expect(new Set(casesAskedOf(setup, "v1"))).toEqual(
		new Set([...late, ...order.slice(0, 2)]),
	);
	expect(pickedOf(setup, "v1").sort()).toEqual([...late].sort());
	expect(new Set(shop.sent).size).toBe(shop.sent.length);
}, 20_000);

test("a name nobody recorded sends nothing and changes nothing", async () => {
	const shop = shopOf();
	await shop.start();
	const v1 = shop.worktree("v1", sooner);
	const refused = await shop.tryIt(v1, { cases: "r1,r99" });
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("no recorded case r99 here");
	expect(shop.cases()).toEqual([]);
	expect(shop.sent).toEqual([]);
});

test("the same number is the same cases for every version; the next runs on those used so far, the original not again", async () => {
	const shop = shopOf();
	await shop.start();
	const v1 = shop.worktree("v1", sooner);
	await shop.judged(shop.tryIt(v1, { cases: "3" }));
	const v2 = shop.worktree("v2", "thank you, thank you, it comes Monday");
	const band = judgmentsIn(shop, "original", "original")[0];
	await shop.judged(shop.tryIt(v2));
	const { setup } = experimentOf(shop.records);
	expect(casesAskedOf(setup, "v2")).toEqual(casesAskedOf(setup, "v1"));
	expect(sentOf(shop, "original").size).toBe(3);
	expect([...sentOf(shop, "original").values()].flat()).toHaveLength(9);
	// the band is the original's, once a case: v2 asks nothing more of it
	expect(judgmentsIn(shop, "original", "original")[0]).toEqual(band as never);
}, 20_000);

test("a crash of the original is a result: a version that fixes it wins the case, taken by number or by name", async () => {
	for (const cases of ["6", "r2"]) {
		const shop = shopOf();
		await shop.start();
		shop.ways.crashOn = (name, version) =>
			name === "r2" && version === "original" ? "KeyError: 'x'" : undefined;
		// the words of the original: it does better nowhere else
		const v1 = shop.worktree("v1", "thank you, it comes  Monday");
		const answer = await shop.judged(shop.tryIt(v1, { cases }));
		expect(answer.exit).toBe(0);
		const { setup } = experimentOf(shop.records);
		expect(casesAskedOf(setup, "v1")).toContain("r2");
		const verdict = verdictOf(shop.records, experimentOf(shop.records), "v1");
		const kind = Compare.stateOf(
			shop.records,
			verdict?.comparison ?? 0,
		)?.verdicts.find(({ reading }) => reading === "kind");
		// named, the case is not counted: its replays say it
		expect(cases === "6" ? kind?.moved : kind?.replays).toEqual(
			cases === "6" ? { up: 1, down: 0 } : { better: 3, same: 0, worse: 0 },
		);
		expect(sentOf(shop, "v1").get("r2")).toHaveLength(3);
		expect(answer.text).toContain("KeyError: 'x'");
	}
}, 20_000);

test("against another version: only the cases both have, and the line that adds the others there", async () => {
	const shop = shopOf();
	await shop.start();
	const v1 = shop.worktree("v1", sooner);
	await shop.judged(shop.tryIt(v1, { cases: "3" }));
	const v2 = shop.worktree("v2", "Monday, thank you", "v1");
	const originals = [...sentOf(shop, "original").values()].flat().length;
	const answer = await shop.judged(
		shop.tryIt(v2, { cases: "5", against: "v1" }),
	);
	expect([...sentOf(shop, "original").values()].flat()).toHaveLength(originals);
	expect(judgmentsIn(shop, "v1", "v2")[0]).toMatchObject({
		cases: 3,
		pairs: 9,
	});
	const { setup } = experimentOf(shop.records);
	const others = casesAskedOf(setup, "v2").slice(3).join(",");
	expect(answer.text).toContain(
		`  cases         on the 3 both run on: gbench try v1 --cases '${others}' adds the other 2 there`,
	);
	await shop.judged(shop.tryIt("v1", { cases: others }));
	await shop.judged(shop.tryIt("v2", { against: "v1" }));
	expect(judgmentsIn(shop, "v1", "v2")[0]).toMatchObject({
		cases: 5,
		pairs: 15,
	});
	expect(new Set(shop.sent).size).toBe(shop.sent.length);
}, 20_000);

test("against a version that ran on none of its cases: nothing to judge, said with the line that does", async () => {
	const shop = shopOf();
	await shop.start();
	const { order } = casesThere(shop.context, experimentOf(shop.records));
	await shop.judged(
		shop.tryIt(shop.worktree("v1", sooner), { cases: order[0] as string }),
	);
	const answer = await shop.tryIt(shop.worktree("v2", "Monday"), {
		cases: order[1] as string,
		against: "v1",
	});
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain(
		"nothing to judge: v1 ran on none of its 1 case",
	);
	expect(answer.next).toEqual([`gbench try v1 --cases ${order[1]}`]);
}, 20_000);

test("1 replay a case: judged, no noise band, nothing blocked; more replays are a wave that adds up", async () => {
	const shop = shopOf();
	await shop.start();
	const v1 = shop.worktree("v1", sooner);
	const one = await shop.judged(shop.tryIt(v1, { cases: "6", replays: "1" }));
	expect(one.exit).toBe(0);
	expect(shop.sent).toHaveLength(12);
	expect(judgmentsIn(shop, "original", "original")).toEqual([]);
	expect(judgmentsIn(shop, "original", "v1")[0]).toMatchObject({ pairs: 6 });
	expect(one.text).toContain("better");

	// picked up with nothing said, it is what it was asked
	await shop.judged(shop.tryIt("v1"));
	expect(shop.sent).toHaveLength(12);

	await shop.judged(shop.tryIt("v1", { replays: "3" }));
	expect(shop.sent).toHaveLength(36);
	expect(new Set(shop.sent).size).toBe(36);
	expect(judgmentsIn(shop, "original", "v1")).toMatchObject([{ pairs: 18 }]);
	expect(judgmentsIn(shop, "original", "original")).toMatchObject([
		{ pairs: 6 },
	]);
	expect(
		addedByWave(experimentOf(shop.records).setup, "v1")[1]?.[0],
	).toMatchObject({ from: 1, to: 3 });
}, 20_000);

test("a wave left by another line is picked up where it was", async () => {
	const shop = shopOf();
	await shop.start();
	const v1 = shop.worktree("v1", sooner);
	const v2 = shop.worktree("v2", "Monday, thank you");
	let second: Promise<unknown> | undefined;
	shop.ways.onReplay = () => {
		if (shop.sent.length === 4 && !second)
			second = shop.judged(shop.tryIt(v2, { cases: "1" }));
	};
	const left = await shop.tryIt(v1, { cases: "4" });
	await second;
	expect(left.text).toContain("left as it is");
	const [again = ""] = left.next ?? [];
	expect(again).toContain("gbench try v1 --cases 4");
	await shop.judged(shop.tryIt("v1"));
	expect([...sentOf(shop, "v1").values()].map((its) => its.length)).toEqual([
		3, 3, 3, 3,
	]);
	expect(new Set(shop.sent).size).toBe(shop.sent.length);
	expect(judgmentsIn(shop, "original", "v1")[0]).toMatchObject({
		cases: 4,
		pairs: 12,
	});
}, 20_000);

test("finish --confirm: on cases no version has run on, so many as said; none left, it says how to record more", async () => {
	const shop = shopOf({ conversations: 14 });
	await shop.start();
	const v1 = shop.worktree("v1", sooner);
	await shop.judged(shop.tryIt(v1, { cases: "7" }));
	const tried = new Set(casesAskedOf(experimentOf(shop.records).setup, "v1"));
	const asked = await shop.confirm("v1");
	expect(asked.exit).toBe(2);
	expect(asked.text).toContain(
		"on how many cases? 7 recorded cases of shop/write no version of exp:1 has run on",
	);
	const sentBefore = shop.sent.length;
	const confirmed = await shop.judged(shop.confirm("v1", "6"));
	expect(confirmed.text).toContain(
		"confirmed on 6 conversations no version had run on",
	);
	const made = shop.sent.slice(sentBefore);
	expect(made).toHaveLength(2 * 6 * 3);
	expect(made.filter((id) => tried.has(id.split("/")[1] as string))).toEqual(
		[],
	);
	expect(verdictOf(shop.records, experimentOf(shop.records), "v1")?.on).toBe(
		"7 cases, 3 replays",
	);

	const v2 = shop.worktree("v2", "Monday, thank you");
	await shop.judged(shop.tryIt(v2, { cases: "all" }));
	const none = await shop.confirm("v2", "3");
	expect(none.text).toContain(
		"every recorded case of shop/write was run on by a version of exp:1",
	);
	expect(none.text).toContain("record new conversations");
}, 30_000);

test("the newest first; cases recorded since come after those used, the same number the same cases for every version", async () => {
	const shop = shopOf({ conversations: 3 });
	shop.write(
		(await Bun.file(shop.path).text()).replace(
			"from: recording:1",
			"from: shop",
		),
	);
	await shop.start();
	const v1 = shop.worktree("v1", sooner);
	await shop.judged(shop.tryIt(v1, { cases: "3" }));
	shop.record(2);
	const more = await shop.judged(shop.tryIt("v1", { cases: "4" }));
	expect(more.text).toContain("on 4 cases, 3 replays, against the original");
	expect(shop.sent).toHaveLength(24);
	expect(shop.cases()).toEqual(["r1", "r2", "r3", "r4"]);
	const v2 = shop.worktree("v2", "Monday, thank you");
	await shop.judged(shop.tryIt(v2, { cases: "4" }));
	expect([...sentOf(shop, "v2").keys()].sort()).toEqual(shop.cases());
}, 20_000);
