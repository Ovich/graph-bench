// What a version's row and boxes say, always true (S10.7): stopped before anything of it came back, a line refused, a wave
// at work, a confirmation, judgments kept from before, the noise band wherever there is one.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
	type ComparisonDetail,
	EXIT,
	type VerbRequest,
} from "@graph-bench/contracts";
import {
	comparisonDetailResponse,
	versionReplaysResponse,
} from "../instance/comparison-route";
import { git } from "../lib/git-fixture";
import { ReplayEnded } from "../replay";
import { finishVerbOf } from "./finish-verb";
import { Halts } from "./halts";
import { Overview } from "./overview";
import { type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers } from "./version-numbers";

setDefaultTimeout(60_000);

const SOONER = "Monday it comes, thank you";
const LATER = "it comes, thank you, on a Monday";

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
const seen = (shop: Shop) => {
	const [shown] = Overview.experimentsOf(shop.records);
	if (!shown) throw new Error("no experiment shown");
	return shown;
};
const versionSeen = (shop: Shop, name: string) =>
	seen(shop).versions.find((each) => each.name === name);
const boxOf = (shop: Shop, version: string, at: number) =>
	versionSeen(shop, version)?.stage?.times?.find((each) => each.at === at);
const comparisonSeen = async (shop: Shop, n = 0) =>
	(await comparisonDetailResponse(
		shop.records,
		String(n),
	).json()) as ComparisonDetail;
const resultOf = (shop: Shop, version: string) =>
	comparisonSeen(shop, versionSeen(shop, version)?.result);
const neverBack = (shop: Shop, on: string) => {
	shop.ways.onReplay = (id) => {
		if (id.includes(on))
			throw new ReplayEnded({ kind: "lost" }, `${id} never came back`);
	};
};
const GONE = "stopped · 3 replays in a row never came back";

test("V1-15: a version whose first replays never came back says it: its row and box stopped, its cases to replay, whatever line follows", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	neverBack(shop, "/v2/");
	Halts.note(
		shop.records,
		"try",
		await shop.tryIt(shop.worktree("b", LATER), { cases: "6" }),
	);
	const stopped = versionSeen(shop, "v2");
	expect(stopped).toMatchObject({
		unjudged: true,
		stopped: { kind: "gone", words: GONE },
		stage: { at: 2, done: 0, of: 18 },
	});
	expect(stopped?.stage?.halt).toBeDefined();
	const { pairs, cases } = (await versionReplaysResponse(
		shop.records,
		"1",
		"v2",
	).json()) as ComparisonDetail;
	expect([cases.length, pairs.length]).toEqual([6, 18]);
	expect(pairs.every(({ toReplay }) => toReplay)).toBe(true);
	Halts.note(shop.records, "try", await shop.tryIt("v1"));
	expect(versionSeen(shop, "v2")).toMatchObject({
		stopped: { words: GONE },
		stage: { at: 2, done: 0, of: 18 },
	});
});

test("V1-15: the original's replays that never come back stop the version whose line sent them too", async () => {
	const shop = await started();
	neverBack(shop, "/");
	await shop.tryIt(shop.worktree("a", SOONER), { cases: "6" });
	for (const name of ["original", "v1"])
		expect(versionSeen(shop, name)).toMatchObject({
			stopped: { words: GONE },
			stage: { done: 0, of: 18 },
		});
});

test("V1-16: a line refused before it sent anything marks nothing: no stop, its result stays; one refused once its replays were sent does", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	const before = JSON.stringify(seen(shop));
	const typed = (verb: "try" | "finish", flags: VerbRequest["flags"]) =>
		inOwnNumbers(
			verb === "try" ? tryVerbOf(shop.ways) : finishVerbOf(shop.ways),
		)(shop.context, {
			verb,
			args: ["v1"],
			typed: "v1",
			flags,
			folder: shop.folder,
		});
	for (const refused of [
		await typed("try", { cases: "r999" }),
		await typed("finish", { confirm: true }),
		await typed("finish", {}),
	]) {
		expect(refused.exit).toBe(EXIT.refused);
		expect(JSON.stringify(seen(shop))).toBe(before);
	}
	// its first replay sent, a model nobody agreed to pay for
	await inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
		verb: "try",
		args: [shop.worktree("b", `${LATER} by claude-opus-5-5`)],
		flags: {},
		folder: shop.folder,
	});
	expect(versionSeen(shop, "v2")?.stage?.halt?.cause).toContain(
		"calls claude-opus-5-5",
	);
});

test("V1-18, V1-22: while others are replayed after a picked case, the cases listed are counted whole", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "r1" }));
	const alone = await resultOf(shop, "v1");
	expect(alone.conversations).toBe(1);
	const said = new Set<string>();
	let reading: Promise<unknown> = Promise.resolve();
	shop.ways.onReplay = () => {
		reading = reading.then(async () => {
			const { cases, conversations } = await resultOf(shop, "v1");
			said.add(
				`${cases.length} cases, ${conversations}, ${cases.filter((each) => each.picked).length} picked`,
			);
		});
	};
	await shop.tryIt("v1", { cases: "8" }).catch(() => {});
	await reading;
	expect([...said]).toEqual(["9 cases, 8, 1 picked"]);
});

test("V1-19, V1-23, V1-22: a confirmation is one box from its first replay to its last judgment, the boxes before it still; then its cases are counted and it has its band", async () => {
	const shop = await started({ conversations: 24 });
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "8" }));
	const boxes = () =>
		JSON.stringify([1, 2, 3].map((at) => boxOf(shop, "v1", at)));
	const before = boxes();
	const seenAt: string[] = [];
	const ask = () => {
		const { stage, progress } = versionSeen(shop, "v1") ?? {};
		if (!progress || !boxOf(shop, "v1", 4)) return;
		expect(stage?.at).toBe(4);
		expect(boxes()).toBe(before);
		if (seenAt.at(-1) !== stage?.unit) seenAt.push(stage?.unit ?? "");
	};
	shop.ways.onReplay = ask;
	const watching = setInterval(ask, 1);
	try {
		await shop.judged(shop.confirm("v1", "8"));
	} finally {
		clearInterval(watching);
	}
	expect(seenAt).toEqual(["replays", "judgments"]);
	expect(boxes()).toBe(before);
	const { stage, confirmation } = versionSeen(shop, "v1") ?? {};
	expect(stage).toMatchObject({ at: 4, words: "confirmation done" });
	const box = boxOf(shop, "v1", 4);
	const { at = "", judgedAt = "" } =
		seen(shop).comparisons.find(({ n }) => n === confirmation) ?? {};
	expect(box?.endedAt).toBe(judgedAt);
	expect((box?.startedAt ?? "") < at).toBe(true);
	expect(Overview.of(shop.records).experiments[0]?.cases).toBe(16);
	expect(
		showExperiment(shop.context, {
			verb: "show",
			args: ["exp:1"],
			flags: {},
			folder: shop.folder,
		}).text,
	).toContain("16 of 24 cases");
	const { comparison } = await comparisonSeen(shop, confirmation);
	expect(comparison?.verdicts.every(({ spread }) => spread)).toBe(true);
	// the original against itself there is no look at the version
	expect([comparison?.look, comparison?.confidence]).toEqual([1, 0.95]);
});

test("V1-20: a version whose judgments are all kept from before is judged, and says they are reused", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	// other code, the same outputs
	const same = shop.worktree("b", LATER);
	writeFileSync(join(same, "notes.txt"), "nothing it runs");
	git(same, "add", ".");
	shop.commit(same, SOONER);
	await shop.judged(shop.tryIt(same, { cases: "6" }));
	const { stage } = versionSeen(shop, "v2") ?? {};
	expect(stage).toMatchObject({ at: 3, words: "v2 judged" });
	const box = boxOf(shop, "v2", 3);
	expect(box?.of).toBeGreaterThan(0);
	expect(box?.reused).toBe(box?.of as number);
	expect(box?.startedAt).toBeUndefined();
});

test("V1-22: a version against another has the original's band on its cases; the list has it for a question not judged yet", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "8" }));
	await shop.judged(
		shop.tryIt(shop.worktree("b", LATER), { cases: "8", against: "v1" }),
	);
	const { a, comparison } = await resultOf(shop, "v2");
	expect(a).toBe("v1");
	expect(comparison?.verdicts.every(({ spread }) => spread)).toBe(true);
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt(shop.worktree("c", "on Monday, sorry"), { cases: "8" });
	const [newest] = seen(shop).comparisons;
	expect(newest?.b).toBe("v3");
	for (const { standing, spread } of newest?.verdicts ?? [])
		if (standing === "not judged yet") expect(spread).toBeDefined();
	expect(
		newest?.verdicts.some(({ standing }) => standing === "not judged yet"),
	).toBe(true);
});
