// What the page reads of a version before any judge was asked: its replays beside the original's, case by case, and one
// of them whole; then the same version by its comparison, the same outputs with what was said of them.

import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
	type ComparisonDetail,
	EXIT,
	type PairDetail,
	standingWordOf,
	type VersionDiff,
} from "@graph-bench/contracts";
import { showComparisonAnswer } from "../compare/comparison-show";
import { FILE, shopWith } from "../experiment/shop.fixture";
import { verdictOf } from "../experiment/verdict-words";
import { git } from "../lib/git-fixture";
import { type ExperimentRecord, scriptFileOf } from "../records";
import { Versions } from "../versions";
import {
	comparisonDetailResponse,
	pairDetailResponse,
	replayPairResponse,
	sampleViewOf,
	versionDiffResponse,
	versionReplaysResponse,
} from "./comparison-route";

setDefaultTimeout(30_000);

const outputOf = (side: PairDetail["a"]) => side?.nodes[0]?.output;

test("a version replayed and not judged: its cases and both outputs, no result; judged, the same with them", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const made = shop.worktree("a", "Monday it comes, thank you");
	expect(versionReplaysResponse(shop.records, "1", "v1").status).toBe(404);
	const read = async () =>
		(await versionReplaysResponse(
			shop.records,
			"1",
			"v1",
		).json()) as ComparisonDetail;
	const early: Promise<ComparisonDetail>[] = [];
	shop.ways.onReplay = () => early.push(read());
	await shop.tryIt(made, { until: "replays" });
	const detail = await read();
	const judgedBy = detail.experiment.rubric.criteria;
	// from its first replay on, the same cases and pairs in the same order; what is still to come says so
	const placed = ({ cases, pairs }: ComparisonDetail) => [
		cases.map((each) => each.case),
		pairs.map((each) => `${each.id} ${each.case}`),
	];
	const all = await Promise.all(early);
	expect(all.length).toBeGreaterThan(3);
	for (const each of all) expect(placed(each)).toEqual(placed(detail));
	const toCome = all.map(
		({ pairs }) => pairs.filter(({ toReplay }) => toReplay).length,
	);
	expect(toCome[0]).toBe(detail.pairs.length);
	expect(toCome.at(-1)).toBeLessThan(detail.pairs.length);
	expect(detail.cases.map((each) => each.case)).toEqual(shop.cases());
	expect(detail).toMatchObject({ a: "original", b: "v1" });
	expect(detail.comparison).toBeUndefined();
	expect(detail.versions.b?.why).toBe("it says: Monday it comes, thank you");
	expect(detail.node?.name).toBe("write");
	expect(detail.cases.map((each) => each.case).sort()).toEqual(
		shop.cases().sort(),
	);
	expect(detail.conversations).toBe(shop.cases().length);
	// every question is there, its answers to come
	expect(
		detail.pairs.every(
			({ toReplay, readings }) =>
				!toReplay &&
				readings.length === judgedBy.length &&
				readings.every(({ pending }) => pending),
		),
	).toBe(true);
	expect(new Set(detail.pairs.map(({ id }) => id)).size).toBe(
		detail.pairs.length,
	);

	const [first] = detail.pairs;
	const pair = (await replayPairResponse(
		shop.records,
		"1",
		"v1",
		first?.id,
	).json()) as PairDetail;
	expect(pair.case).toBe(first?.case as string);
	expect(outputOf(pair.a)).toContain("thank you, it comes Monday");
	expect(outputOf(pair.b)).toContain("Monday it comes, thank you");
	expect(pair.judgements).toEqual([]);
	expect(replayPairResponse(shop.records, "1", "v1", "p99").status).toBe(404);
	expect(versionReplaysResponse(shop.records, "1", "v8").status).toBe(404);

	await shop.judged(shop.tryIt(made));
	const [last] = shop.records.comparisons.newest(1);
	const judged = (await comparisonDetailResponse(
		shop.records,
		`${last?.n}`,
	).json()) as ComparisonDetail;
	expect(judged).toMatchObject({ a: "original", b: "v1" });
	expect(judged.comparison?.verdicts.length).toBeGreaterThan(0);
	expect(judged.conversations).toBe(detail.conversations);
	// what must not worsen and lost nothing: the word of the record, and what could still hide under it
	const length = judged.comparison?.verdicts.find(
		({ reading }) => reading === "length",
	);
	expect(length && standingWordOf(length)).toBe("no loss seen");
	expect(judged.couldHide?.length).toBeGreaterThan(0);
	expect(judged.couldHide).not.toHaveProperty("says when");
	// a pair is named the same in both, and holds the same two outputs
	const named = ({ pairs }: ComparisonDetail) =>
		pairs.map((each) => `${each.id} ${each.case}`);
	expect(named(judged)).toEqual(named(detail));
	expect(judged.cases.map((each) => each.case)).toEqual(shop.cases());
	expect(judged.pairs.flatMap(({ readings }) => readings)).not.toContainEqual(
		expect.objectContaining({ pending: true }),
	);
	const same = (await pairDetailResponse(
		shop.records,
		`${last?.n}`,
		first?.id,
	).json()) as PairDetail;
	expect([same.a?.id, same.b?.id]).toEqual([pair.a?.id, pair.b?.id]);
	expect(same.judgements.length).toBeGreaterThan(0);
});

test("a round in waves: each wave's comparison names every pair as the version's replays do, from its first replay to its result, the same size throughout (sequential-testing#D27)", async () => {
	// 12 conversations of 3 cases: 6 worked on, the quick look then waves of 3 and 3; 6 held back
	const shop = shopWith({
		conversations: 36,
		threadOf: (n) => `thread-${Math.ceil(n / 3)}`,
	});
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "thank you, it comes soon"), { full: true }),
	);
	const named = ({ pairs }: ComparisonDetail) =>
		pairs.map((each) => `${each.id} ${each.case}`);
	const replays = (await versionReplaysResponse(
		shop.records,
		"1",
		"v1",
	).json()) as ComparisonDetail;
	const waves = shop.records.comparisons
		.of(1)
		.filter(({ setup }) => setup.b === "v1" && setup.wave);
	expect(waves.map(({ setup }) => setup.wave?.k)).toEqual([0, 1, 2]);
	const details = await Promise.all(
		waves.map(
			async ({ n }) =>
				(await comparisonDetailResponse(
					shop.records,
					`${n}`,
				).json()) as ComparisonDetail,
		),
	);
	for (const detail of details) {
		expect(named(detail)).toEqual(named(replays));
		expect(detail.cases.map((each) => each.case)).toEqual(
			replays.cases.map((each) => each.case),
		);
	}
	// the quick look: one pair of each conversation's first case answered, the rest not in it (read after the round, all
	// replayed by then)
	const [quick] = details;
	const answered = (detail?: ComparisonDetail) =>
		(detail?.pairs ?? []).filter(
			({ toReplay, readings }) =>
				!toReplay && readings.every(({ pending }) => !pending),
		);
	expect(answered(quick)).toHaveLength(6);
	expect(quick?.pairs).toHaveLength(18 * 3);
	// a pair drawn in the quick look keeps its id, its two outputs and its answers in every later wave
	const [first] = answered(quick);
	const sidesIn = async ({ n }: { n: number }) =>
		(await pairDetailResponse(
			shop.records,
			`${n}`,
			first?.id,
		).json()) as PairDetail;
	const [early, late] = await Promise.all(
		[waves[0], waves.at(-1)].map((each) => sidesIn(each as { n: number })),
	);
	expect([late?.a?.id, late?.b?.id]).toEqual([early?.a?.id, early?.b?.id]);
	// the CLI names it so too: show compare:N points at the first pair the wave drew, and shows it by that id
	const quickRecord = waves[0];
	const shown = showComparisonAnswer(shop.context, `compare:${quickRecord?.n}`);
	expect(shown.next).toEqual([
		`gbench show compare:${quickRecord?.n}/${quickRecord?.setup.pairs[0]?.id}`,
	]);
	expect(
		showComparisonAnswer(shop.context, `compare:${quickRecord?.n}/${first?.id}`)
			.exit,
	).toBe(EXIT.done);
	// the conversations held back for finish, each with its labelled cases, for the Held back band
	expect(quick?.heldBack).toHaveLength(6);
	expect(quick?.heldBack?.[0]?.cases).toHaveLength(3);
	expect(
		quick?.heldBack?.flatMap(({ cases }) => cases.map((each) => each.case)),
	).toEqual(
		expect.arrayContaining(
			(shop.records.experiments.get(1) as ExperimentRecord).setup.cases.test ??
				[],
		),
	);
	// a pair the quick look did not draw opens as the replays it has
	const drawn = new Set(answered(quick).map(({ id }) => id));
	const hollow = quick?.pairs.find(({ id }) => !drawn.has(id));
	expect(
		pairDetailResponse(shop.records, `${waves[0]?.n}`, hollow?.id).status,
	).toBe(200);
});

test("a version finished with: both outputs of the final step; replays made to confirm it are no pair of its replays; the questions first asked are named", async () => {
	const atFinal = `  at the final step:
    read: sent
    better:
      facts: Which promises only what the shop can keep?
`;
	const shop = shopWith({ conversations: 8 });
	const reader = scriptFileOf(shop.records.project, "readers", "sent");
	mkdirSync(dirname(reader), { recursive: true });
	writeFileSync(
		reader,
		"export default ({ nodes }) => `as sent: ${JSON.stringify(nodes.at(-1).output)}`;",
	);
	shop.write(FILE.replace("  may pay for:", `${atFinal}  may pay for:`));
	await shop.judged(shop.start());
	shop.write(
		FILE.replace("rather receive", "rather get").replace(
			"  may pay for:",
			`${atFinal}  may pay for:`,
		),
	);
	await shop.judged(shop.start());
	await shop.tryIt(shop.worktree("a", "Monday it comes, thank you"), {
		until: "replays",
	});
	const replays = async () =>
		(await versionReplaysResponse(
			shop.records,
			"1",
			"v1",
		).json()) as ComparisonDetail;
	const before = await replays();
	const pair = (await replayPairResponse(
		shop.records,
		"1",
		"v1",
		before.pairs[0]?.id,
	).json()) as PairDetail;
	expect(pair.b?.nodes.map(({ node }) => node)).toEqual(["write", "send"]);
	expect(pair.b?.through).toBe("send");
	await shop.judged(shop.finish("v1"));
	expect((await replays()).pairs).toEqual(before.pairs);
	const [confirming] = shop.records.comparisons.newest(1);
	const detail = (await comparisonDetailResponse(
		shop.records,
		`${confirming?.n}`,
	).json()) as ComparisonDetail;
	expect(detail.firstAsked).toEqual(["kind (first)"]);
	// the final step is read by a reader of its own, the step improved as it is
	const read = (await pairDetailResponse(
		shop.records,
		`${confirming?.n}`,
		"p1",
	).json()) as PairDetail;
	expect([read.reader, read.finalReader]).toEqual([undefined, "sent"]);
	expect(
		read.read?.b.find(({ readings }) => readings.includes("facts"))?.text,
	).toStartWith("as sent: ");
	expect(detail.comparison?.verdicts[0]).toMatchObject({
		reading: "facts",
		nodes: ["send"],
	});
}, 20_000);

test("an ended experiment's code is read against its own original: its diff, its files and what each was built on stay, whatever is pinned since", async () => {
	const shop = shopWith();
	const { records } = shop;
	await shop.judged(shop.start());
	const made = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(made));
	shop.commit(made, "Monday, thank you, it comes");
	await shop.judged(shop.tryIt(made));
	const read = async (n: number, version: string) => {
		const experiment = records.experiments.get(n) as ExperimentRecord;
		const of = records.comparisons
			.of(n)
			.find(({ setup }) => setup.a === "original" && setup.b === version);
		const detail = (await comparisonDetailResponse(
			records,
			`${of?.n}`,
		).json()) as ComparisonDetail;
		const diff = (await versionDiffResponse(
			records,
			`${n}`,
			version,
		).json()) as VersionDiff;
		return {
			files: detail.versions.b?.changes,
			diff,
			builtOn: verdictOf(
				records,
				Versions.at(shop.context),
				experiment,
				version,
			)?.parent,
		};
	};
	const before = [await read(1, "v1"), await read(1, "v2")];
	const counted = { path: "reply.txt", added: 1, removed: 1 };
	expect(before[0]?.files).toEqual([counted]);
	expect(before[0]?.diff.files).toEqual([
		{
			...counted,
			hunks: expect.stringContaining("+Monday it comes, thank you"),
		},
	]);
	expect(before.map(({ builtOn }) => builtOn)).toEqual([undefined, "v1"]);

	// the person takes v1, and the next experiment is measured from there
	const v1 = records.versions.get("v1")?.commit as string;
	git(shop.folder, "merge", "-q", "--ff-only", v1);
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, FILE);
	await shop.judged(shop.start({}, other));
	expect(records.versions.get("original")?.commit).toBe(v1);
	expect([await read(1, "v1"), await read(1, "v2")]).toEqual(before);

	// the same commit tried there is read against that one
	await shop.judged(shop.tryIt(made));
	const there = await read(2, "v2");
	expect(there.diff.files[0]?.hunks).toContain("-Monday it comes, thank you");
	expect(there.files).toEqual([counted]);
	expect(versionDiffResponse(records, "2", "v1").status).toBe(404);
});

test("a whole graph's sample gives the pair its store; a step's sample none (store-capture §5, T32)", () => {
	const store = {
		seed: [],
		seedNamespaces: [{ namespace: ["profile_writes", "u1"], size: 0 }],
		changes: [
			{
				namespace: ["profile_writes", "u1"],
				key: "w-2",
				change: "add" as const,
				after: { text: "x" },
			},
		],
		misses: [],
		ops: [],
		seededFrom: "r1",
	};
	const sample = {
		id: "exp:1/r1/original/1",
		caseName: "r1",
		version: "original",
		commit: "abc",
		nodes: [{ node: "intake", output: {} }],
		sources: {},
		calls: [],
		cost: 0,
		cache: { read: 0, write: 0 },
		ms: 1,
		at: "2026-12-22T00:00:00.000Z",
	};
	expect(sampleViewOf({ ...sample, store }).store).toEqual(store);
	expect("store" in sampleViewOf(sample)).toBe(false);
});

test("each case's label tip: what it was asked, whole, and the original's recorded output, shortened (sequential-testing §4.1 item 6)", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const made = shop.worktree("a", "Monday it comes, thank you");
	await shop.tryIt(made, { until: "replays" });
	const detail = (await versionReplaysResponse(
		shop.records,
		"1",
		"v1",
	).json()) as ComparisonDetail;
	expect(detail.cases.length).toBeGreaterThan(0);
	for (const each of detail.cases)
		expect(each).toMatchObject({
			input: expect.stringContaining("question of"),
			recordedOutput: `{ "reply": "thank you for writing, it comes Monday" }`,
		});
});
