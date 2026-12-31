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
} from "../instance/reading/experiment-detail";
import { git } from "../lib/git-fixture";
import { ReplayEnded } from "../replay";
import { VersionNotReady, VersionServerEnded } from "../versions";
import { finishVerbOf } from "./finish-verb";
import { Halts } from "./halts";
import { Overview } from "./reading/overview";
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
	// its first replay sent, a model with no price
	await inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
		verb: "try",
		args: [shop.worktree("b", `${LATER} by claude-haiku-5-5-next`)],
		flags: {},
		folder: shop.folder,
	});
	expect(versionSeen(shop, "v2")?.stage?.halt?.cause).toContain(
		"calls claude-haiku-5-5-next, with no price",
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
	expect([...said]).toEqual(["8 cases, 8, 1 picked"]);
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
	expect(seenAt).toEqual(["replays", "replays judged"]);
	expect(boxes()).toBe(before);
	const { stage, confirmation } = versionSeen(shop, "v1") ?? {};
	expect(stage).toMatchObject({ at: 4, words: "confirmation · confirmed" });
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
	expect(box?.startedAt).toBeDefined();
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

/** `version`'s server, asked once for all its replays, answers with this error. */
const refusing = (shop: Shop, version: string, error: Error) => {
	const { sender } = shop.ways;
	shop.ways.sender = (...reach) => {
		const its = sender?.(...reach) as NonNullable<
			ReturnType<NonNullable<typeof sender>>
		>;
		return {
			...its,
			check: (name, cases) => {
				if (name === version) throw error;
				return its.check(name, cases);
			},
		};
	};
	return () => {
		shop.ways.sender = sender as NonNullable<typeof sender>;
	};
};
const shown = (shop: Shop, address: string) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [address],
		flags: {},
		folder: shop.folder,
	});
const shownOf = (shop: Shop, address: string) => shown(shop, address).text;
const nextOf = (shop: Shop, address: string) => shown(shop, address).next;

test("V1-61: a version whose original didn't start, or whose install failed, is not asked for another commit", async () => {
	const shop = await started();
	refusing(
		shop,
		"v1",
		new VersionNotReady("v1", "v1 not ready: its install failed", [
			"another install is named in gbench.json",
		]),
	);
	await shop.tryIt(shop.worktree("a", SOONER), { cases: "6" });
	expect(nextOf(shop, "v1")).toEqual([
		"another install is named in gbench.json",
		"gbench try v1 --cases 6",
	]);
	const other = await started();
	refusing(
		other,
		"original",
		new VersionServerEnded("original", "original not ready: its server ended"),
	);
	await other.tryIt(other.worktree("a", SOONER), { cases: "6" });
	expect(nextOf(other, "v1")).toEqual(["gbench try v1"]);
});

test("V1-34: a version refused before anything of it ran leaves no row, by try or finish; put right, it takes its place", async () => {
	const shop = await started({ conversations: 24 });
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	const before = [JSON.stringify(seen(shop)), shownOf(shop, "exp:1")];
	const putRight = refusing(
		shop,
		"v2",
		new ReplayEnded(
			{ kind: "refused", stepGoneFrom: "v2" },
			"not replayable: v2's shop has no step write; its steps: plan, send",
		),
	);
	const lost = shop.worktree("b", LATER);
	for (const line of [
		() => shop.tryIt(lost, { cases: "6" }),
		() => shop.confirm(lost, "8"),
	]) {
		const refused = await line();
		expect(refused.exit).toBe(EXIT.refused);
		expect(refused.text).toContain("has no step write");
		expect([JSON.stringify(seen(shop)), shownOf(shop, "exp:1")]).toEqual(
			before,
		);
	}
	putRight();
	// by its short commit, as its refusal names it in the experiment's own numbering
	const commit = git(lost, "rev-parse", "--short=7", "HEAD");
	await shop.judged(
		inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
			verb: "try",
			args: [commit],
			typed: commit,
			flags: { cases: "6" },
			folder: shop.folder,
		}),
	);
	expect(versionSeen(shop, "v2")?.result).toBeDefined();
});

test("V1-34: a version whose server didn't start says so in its row, with the error's name, and opens on its cases", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "6" }));
	refusing(
		shop,
		"v2",
		new VersionServerEnded(
			"v2",
			"v2 not ready: its server ended before it answered: ImportError: no module named TypeError; its log: C:/logs/OSError.log",
		),
	);
	const failed = await shop.tryIt(shop.worktree("b", LATER), { cases: "6" });
	expect(failed.exit).toBe(EXIT.failed);
	expect(versionSeen(shop, "v2")).toMatchObject({
		unjudged: true,
		stopped: { words: "stopped · server didn't start: ImportError" },
		// V1-43: it stands at its start, stopped there
		stage: {
			at: 0,
			words: "starting v2, stopped",
			start: { startedAt: expect.any(String), endedAt: expect.any(String) },
		},
	});
	expect(versionSeen(shop, "v1")?.stopped).toBeUndefined();
	const { cases } = (await versionReplaysResponse(
		shop.records,
		"1",
		"v2",
	).json()) as ComparisonDetail;
	expect(cases.length).toBe(6);
	expect(shownOf(shop, "v2")).toContain(
		"  stopped · server didn't start: ImportError",
	);
	// V1-61: what try said to do, never the same commit again
	expect(failed.next[0]).toBe("fix the code its log names and commit, then:");
	expect(nextOf(shop, "v2")).toEqual([
		"fix the code its log names and commit, then:",
		"gbench try ../b --cases 6",
	]);
	expect(nextOf(shop, "v2")).toEqual(failed.next);
});
