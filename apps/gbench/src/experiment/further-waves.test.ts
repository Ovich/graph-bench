// What a further wave of a version leaves as it was, and what the boxes count while it works (S10.10): a pair's name, the
// judgments so far, the original's own replays, the start.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ComparisonDetail } from "@graph-bench/contracts";
import {
	comparisonDetailResponse,
	versionReplaysResponse,
} from "../instance/comparison-route";
import { Overview } from "./overview";
import { FILE, type Shop, shopWith } from "./shop.fixture";

setDefaultTimeout(60_000);

const SOONER = "Monday it comes, thank you";

const open: Shop[] = [];
const started = async (made: Parameters<typeof shopWith>[0] = {}) => {
	const shop = shopWith(made);
	open.push(shop);
	await shop.start();
	return shop;
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});
const versionSeen = (shop: Shop, name: string) =>
	Overview.experimentsOf(shop.records)[0]?.versions.find(
		(each) => each.name === name,
	);
const NO_JUDGE = { pollMs: 5, takenMs: 100, answerMs: 200 };

/** The pairs a version's address opens, by name: its case and its place in it. */
async function pairsNamed(shop: Shop, address: "replays" | "comparison") {
	const answer =
		address === "replays"
			? versionReplaysResponse(shop.records, "1", "v1")
			: comparisonDetailResponse(
					shop.records,
					String(versionSeen(shop, "v1")?.result),
				);
	const { pairs } = (await answer.json()) as ComparisonDetail;
	const byCase = Map.groupBy(pairs, (each) => each.case);
	return Object.fromEntries(
		pairs.map((each) => [
			each.id,
			`${each.case}/${byCase.get(each.case)?.indexOf(each)}`,
		]),
	);
}

test("a pair keeps its name for good: more cases, then more replays, take the next numbers", async () => {
	const shop = await started();
	const made = shop.worktree("a", SOONER);
	// by name they come after those drawn next
	await shop.judged(shop.tryIt(made, { cases: "r8,r9", replays: "2" }));
	const first = await pairsNamed(shop, "comparison");
	expect(Object.keys(first).sort()).toEqual(["p1", "p2", "p3", "p4"]);
	expect(await pairsNamed(shop, "replays")).toEqual(first);
	for (const [cases, replays, last] of [
		// six in all, those two among them
		["6", "2", 12],
		["r8", "3", 13],
	] as const) {
		const before = await pairsNamed(shop, "comparison");
		const judges = shop.ways.wait;
		shop.ways.wait = NO_JUDGE;
		await shop.tryIt("v1", { cases, replays });
		const coming = await pairsNamed(shop, "comparison");
		expect(coming).toMatchObject(before);
		expect(Object.keys(coming)).toHaveLength(last);
		shop.ways.wait = judges;
		await shop.judged(shop.tryIt("v1", { cases, replays }));
		const after = await pairsNamed(shop, "comparison");
		expect(after).toEqual(coming);
		expect(await pairsNamed(shop, "replays")).toEqual(after);
		expect(Object.keys(after).sort()).toEqual(
			Array.from({ length: last }, (_, at) => `p${at + 1}`).sort(),
		);
	}
});

test("V1-47: each wave's pairs are numbered down the page as its cases are shown, while it is replayed as once judged", async () => {
	const shop = await started();
	const namesDown = async (answer: Response) => {
		const { cases, pairs } = (await answer.json()) as ComparisonDetail;
		return cases.map((shown) =>
			pairs.filter((each) => each.case === shown.case).map(({ id }) => id),
		);
	};
	const replayed = () => versionReplaysResponse(shop.records, "1", "v1");
	const made = shop.worktree("a", SOONER);
	const judges = shop.ways.wait;
	shop.ways.wait = NO_JUDGE;
	// recorded r10, r9, r2; by name r10, r2, r9
	await shop.tryIt(made, { cases: "r9,r10,r2", replays: "2" });
	const first = [
		["p1", "p2"],
		["p3", "p4"],
		["p5", "p6"],
	];
	expect(await namesDown(replayed())).toEqual(first);
	shop.ways.wait = judges;
	await shop.judged(shop.tryIt("v1", { cases: "r9,r10,r2", replays: "2" }));
	const compared = () =>
		comparisonDetailResponse(
			shop.records,
			String(versionSeen(shop, "v1")?.result),
		);
	expect(await namesDown(compared())).toEqual(first);
	await shop.judged(shop.tryIt("v1", { cases: "r11,r1,r3", replays: "2" }));
	const both = [
		["p7", "p8"],
		["p1", "p2"],
		["p3", "p4"],
		["p9", "p10"],
		["p5", "p6"],
		["p11", "p12"],
	];
	expect(await namesDown(compared())).toEqual(both);
	expect(await namesDown(replayed())).toEqual(both);
});

const stageSeen = (shop: Shop, name: string) => versionSeen(shop, name)?.stage;
const boxSeen = (shop: Shop, name: string, at: number) =>
	stageSeen(shop, name)?.times?.find((each) => each.at === at);

/** What is seen as each version's server starts, and as each replay is sent. */
function watched<Seen>(shop: Shop, see: () => Seen) {
	const starting: Record<string, Seen> = {};
	const replaying: Seen[] = [];
	const { sender } = shop.ways;
	shop.ways.sender = (...reach) => {
		const its = sender?.(...reach) as NonNullable<
			ReturnType<NonNullable<typeof sender>>
		>;
		return {
			...its,
			check: (name, cases) => {
				starting[name] = see();
				return its.check(name, cases);
			},
		};
	};
	shop.ways.onReplay = () => {
		replaying.push(see());
	};
	return { starting, replaying };
}

test("V1-29, V1-32: the start is under way until the first replay is sent; then the original's box counts those being sent", async () => {
	const shop = await started();
	const { starting, replaying } = watched(shop, () => versionSeen(shop, "v1"));
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "r1" }));
	for (const version of ["original", "v1"]) {
		const { stage, progress } = starting[version] ?? {};
		expect(stage?.start?.startedAt).toBeDefined();
		expect(stage?.start?.endedAt).toBeUndefined();
		expect(stage?.words).toBe("starting v1");
		expect(progress?.startedAt).toBeDefined();
	}
	const [first] = replaying;
	expect(first?.stage?.start?.endedAt).toBeDefined();
	expect(first?.stage?.times?.[0]).toMatchObject({ at: 1, done: 0, of: 3 });
	expect(boxSeen(shop, "v1", 1)).toMatchObject({
		done: 3,
		startedAt: expect.any(String),
		endedAt: expect.any(String),
	});
});

test("V1-30, V1-31, V1-33: a further wave at work: started from its first moment, what is judged stays counted, and the total asked is the total at the end", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "3" }));
	const before = boxSeen(shop, "v1", 3)?.of ?? 0;
	expect(before).toBeGreaterThan(0);
	const ofOriginal = boxSeen(shop, "original", 3)?.of ?? 0;
	expect(ofOriginal).toBeGreaterThan(0);
	const { starting, replaying } = watched(shop, () => versionSeen(shop, "v1"));
	const judges = shop.ways.wait;
	shop.ways.wait = NO_JUDGE;
	await shop.tryIt("v1", { cases: "10" });
	expect(starting.original?.progress?.startedAt).toBeDefined();
	for (const seen of [starting.original, ...replaying])
		expect(seen?.stage?.judged).toEqual({
			done: before,
			of: before,
			waves: [
				{ done: before, of: before },
				{ done: 0, of: 0 },
			],
		});
	const asked = boxSeen(shop, "v1", 3);
	expect(asked?.done).toBe(before);
	expect(asked?.of).toBeGreaterThan(before);
	// the original against itself is its own box's, at work too
	expect(boxSeen(shop, "original", 3)?.done).toBe(ofOriginal);
	shop.ways.wait = judges;
	await shop.judged(shop.tryIt("v1", { cases: "10" }));
	const after = boxSeen(shop, "v1", 3);
	expect([after?.done, after?.of]).toEqual([asked?.of, asked?.of]);
	expect(after?.waves?.map(({ of }) => of)).toEqual(
		asked?.waves?.map(({ of }) => of),
	);
});

test("SH-10: the judging's time is every wave's, from the first one's judges to the last one's; asked other questions, it is theirs", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "3" }));
	const first = boxSeen(shop, "v1", 3);
	expect(first?.startedAt).toBeDefined();
	await Bun.sleep(20);
	await shop.judged(shop.tryIt("v1", { cases: "10" }));
	const both = boxSeen(shop, "v1", 3);
	expect(both?.startedAt).toBe(first?.startedAt as string);
	expect(Date.parse(both?.endedAt ?? "")).toBeGreaterThan(
		Date.parse(first?.endedAt ?? ""),
	);
	expect(both?.lines).toBe(2);
});

test("V1-31: a confirmation's total is the same while it is judged and once it is", async () => {
	const shop = await started({ conversations: 24 });
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	const asked = new Set<number>();
	const watching = setInterval(() => {
		const { stage } = versionSeen(shop, "v1") ?? {};
		if (stage?.at === 4 && stage.unit === "replays judged")
			asked.add(stage.of ?? 0);
	}, 1);
	try {
		await shop.judged(shop.confirm("v1", "8"));
	} finally {
		clearInterval(watching);
	}
	asked.add(boxSeen(shop, "v1", 4)?.of ?? 0);
	expect([...asked]).toEqual([expect.any(Number)]);
});

test("a version judged against another: that one's replays are its first step, reused, from when they were sent", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "3" }));
	await shop.judged(
		shop.tryIt(shop.worktree("b", "it comes, thank you, on a Monday"), {
			cases: "3",
			against: "v1",
		}),
	);
	expect(boxSeen(shop, "v2", 1)).toMatchObject({
		name: "v1 replays",
		done: 9,
		of: 9,
		reusedFrom: boxSeen(shop, "v1", 2)?.startedAt,
	});
});

test("V1-35: a question added leaves the band of the older ones, against another version too; it has its own once the original is judged on it", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "8" }));
	const later = shop.worktree("b", "it comes, thank you, on a Monday");
	await shop.judged(shop.tryIt(later, { cases: "8", against: "v1" }));
	const banded = async () => {
		const { comparison } = (await comparisonDetailResponse(
			shop.records,
			String(versionSeen(shop, "v2")?.result),
		).json()) as ComparisonDetail;
		return Object.fromEntries(
			(comparison?.verdicts ?? []).map(({ reading, spread }) => [
				reading,
				spread,
			]),
		);
	};
	const before = await banded();
	expect(Object.values(before)).not.toContain(undefined);
	shop.write(
		FILE.replace(
			"  may pay for:",
			"    facts: Which reply claims nothing of its own?\n  may pay for:",
		),
	);
	await shop.judged(shop.tryIt("v2", { against: "v1" }));
	expect(await banded()).toEqual({ ...before, facts: undefined });
	await shop.judged(shop.tryIt("v1"));
	expect((await banded()).facts).toBeDefined();
});

test("V1-42: every replay reused, the start is done and the judging counts while the judges work", async () => {
	const shop = await started();
	const made = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(made, { cases: "6" }));
	const next = join(dirname(shop.path), "next.yaml");
	writeFileSync(next, FILE.replace("arrives\n", "arrives, again\n"));
	expect((await shop.start({}, next)).exit).toBe(0);
	const judging: ReturnType<typeof versionSeen>[] = [];
	const watching = setInterval(() => {
		const its = versionSeen(shop, "v1");
		if (its?.progress?.doing === "judging") judging.push(its);
	}, 1);
	try {
		await shop.judged(shop.tryIt(made, { cases: "6" }));
	} finally {
		clearInterval(watching);
	}
	expect(judging.length).toBeGreaterThan(0);
	for (const each of judging) {
		expect(each?.stage).toMatchObject({ at: 3 });
		expect(each?.stage?.start).toBeUndefined();
		expect(each?.stage?.words).toStartWith("judging v1 · ");
		for (const box of [1, 2])
			expect(
				each?.stage?.times?.find(({ at }) => at === box)?.reusedFrom,
			).toBeDefined();
	}
});

test("V1-45: the original's row has its words from the line's start until it is judged", async () => {
	const shop = await started();
	const { starting, replaying } = watched(shop, () =>
		versionSeen(shop, "original"),
	);
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	await shop.judged(shop.tryIt("v1", { cases: "9" }));
	const all = [...Object.values(starting), ...replaying];
	expect(all.filter((each) => !each?.progress)).toEqual([]);
	expect(versionSeen(shop, "original")?.progress).toBeUndefined();
});
