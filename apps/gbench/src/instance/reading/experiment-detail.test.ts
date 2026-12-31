// What the page reads of a version before any judge was asked: its replays beside the original's, case by case, and one
// of them whole; then the same version by its comparison, the same outputs with what was said of them.

import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
	type ComparisonDetail,
	type PairDetail,
	type RangeAnswerOf,
	type RunDetail,
	replayNameOf,
	standingWordOf,
	type VersionDiff,
} from "@graph-bench/contracts";
import { FILE, shopWith } from "../../experiment/shop.fixture";
import { freeLoopbackPort } from "../../lib/free-port";
import { git } from "../../lib/git-fixture";
import { scriptFileOf } from "../../records";
import { serveMachinery } from "../machinery-server";
import {
	comparisonDetailResponse,
	pairDetailResponse,
	replayPairResponse,
	sampleViewOf,
	versionDiffResponse,
	versionReplaysResponse,
} from "./experiment-detail";

setDefaultTimeout(30_000);

const outputOf = (side: PairDetail["a"]) => side?.nodes[0]?.output;

test("a version replayed and not judged: its cases and both outputs, no result; judged, the same with them", async () => {
	const shop = shopWith();
	await shop.start();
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
	// no judging panel beside it: its replays are in, its judge files wait
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt(made);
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
	// in the order of the file's list
	expect(detail.cases.map((each) => each.case)).toEqual(shop.cases());
	expect(detail).toMatchObject({ a: "original", b: "v1" });
	expect(detail.comparison).toBeUndefined();
	expect(detail.versions.b?.why).toBe("it says: Monday it comes, thank you");
	// each case as somebody reads it: what its conversation opens on, which turn of it this is, when
	expect(detail.cases[1]?.recorded).toEqual({
		opens: "question of r2",
		said: "question of r2",
		turn: 1,
		turns: 1,
		at: expect.any(String),
	});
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
	const pair = (await (
		await replayPairResponse(shop.records, "1", "v1", first?.id)
	).json()) as PairDetail;
	expect(pair.case).toBe(first?.case as string);
	expect(outputOf(pair.a)).toContain("thank you, it comes Monday");
	expect(outputOf(pair.b)).toContain("Monday it comes, thank you");
	expect(pair.judgements).toEqual([]);
	expect(
		(await replayPairResponse(shop.records, "1", "v1", "p99")).status,
	).toBe(404);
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
	// what must not get worse, every replay the same: the word of any other, and what could still hide under it
	const length = judged.comparison?.verdicts.find(
		({ reading }) => reading === "length",
	);
	expect(length && standingWordOf(length)).toBe("same");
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
	const same = (await (
		await pairDetailResponse(shop.records, `${last?.n}`, first?.id)
	).json()) as PairDetail;
	expect([same.a?.id, same.b?.id]).toEqual([pair.a?.id, pair.b?.id]);
	expect(same.judgements.length).toBeGreaterThan(0);
});

test("the original before any replay: every case recorded is one of its own, counted as such", async () => {
	const shop = shopWith();
	await shop.start();
	const { cases, conversations } = (await versionReplaysResponse(
		shop.records,
		"1",
		"original",
	).json()) as ComparisonDetail;
	expect(cases.length).toBeGreaterThan(1);
	expect(conversations).toBe(cases.length);
});

test("the original asked on 3 of 12 cases: the count is of those 3, replayed or to come", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.tryIt("original", { cases: "3" });
	const { pairs, cases, conversations } = (await versionReplaysResponse(
		shop.records,
		"1",
		"original",
	).json()) as ComparisonDetail;
	expect(cases).toHaveLength(12);
	expect(new Set(pairs.map((row) => row.case)).size).toBe(3);
	expect(conversations).toBe(3);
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
		`export default ({ nodes }) => \`as sent: \${JSON.stringify(nodes.at(-1).output)}\`;`,
	);
	shop.write(FILE.replace("  safe to replay:", `${atFinal}  safe to replay:`));
	await shop.start();
	// no judging panel beside it: its replays are in, its judge files wait
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	const made = shop.worktree("a", "Monday it comes, thank you");
	await shop.tryIt(made);
	shop.write(
		FILE.replace("rather receive", "rather get").replace(
			"  safe to replay:",
			`${atFinal}  safe to replay:`,
		),
	);
	await shop.start();
	await shop.tryIt(made);
	const replays = async () =>
		(await versionReplaysResponse(
			shop.records,
			"1",
			"v1",
		).json()) as ComparisonDetail;
	const before = await replays();
	const pair = (await (
		await replayPairResponse(shop.records, "1", "v1", before.pairs[0]?.id)
	).json()) as PairDetail;
	expect(pair.b?.nodes.map(({ node }) => node)).toEqual(["write", "send"]);
	expect(pair.b?.through).toBe("send");
	await shop.judged(shop.confirm("v1", "all"));
	expect((await replays()).pairs).toEqual(before.pairs);
	const [confirming] = shop.records.comparisons.newest(1);
	const detail = (await comparisonDetailResponse(
		shop.records,
		`${confirming?.n}`,
	).json()) as ComparisonDetail;
	expect(detail.firstAsked).toEqual(["kind (first)"]);
	// the final step is read by a reader of its own, the step improved as it is
	const read = (await (
		await pairDetailResponse(shop.records, `${confirming?.n}`, "p1")
	).json()) as PairDetail;
	expect([read.reader, read.finalReader]).toEqual([undefined, "sent"]);
	expect(
		read.read?.b.find(({ readings }) => readings.includes("facts")),
	).toHaveProperty("text", expect.stringMatching(/^as sent: /));
	expect(detail.comparison?.verdicts[0]).toMatchObject({
		reading: "facts",
		nodes: ["send"],
	});
}, 20_000);

test("an ended experiment's code is read against its own original: its diff and its files stay, whatever is pinned since", async () => {
	const shop = shopWith();
	const { records } = shop;
	await shop.start();
	const made = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(made));
	shop.commit(made, "Monday, thank you, it comes");
	await shop.judged(shop.tryIt(made));
	const read = async (n: number, version: string) => {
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

	// the person takes v1, and the next experiment is measured from there
	const v1 = records.versions.get("v1")?.commit as string;
	git(shop.folder, "merge", "-q", "--ff-only", v1);
	const other = join(shop.folder, "other.yaml");
	shop.write(FILE, other);
	await shop.start({}, other);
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

test("a later wave under way: its pairs beside those judged, from its first replay on; judged, all are one comparison's", async () => {
	const shop = shopWith({ conversations: 12 });
	await shop.start();
	const made = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(made, { cases: "2" }));
	const newest = () => shop.records.comparisons.newest(1)[0]?.n;
	const read = async () =>
		(await comparisonDetailResponse(
			shop.records,
			`${newest()}`,
		).json()) as ComparisonDetail;
	const first = await read();
	expect(first.pairs).toHaveLength(6);
	const early: Promise<ComparisonDetail>[] = [];
	const readPair = async () =>
		(await (
			await pairDetailResponse(shop.records, `${newest()}`, "p7")
		).json()) as PairDetail;
	const earlyPairs: Promise<PairDetail>[] = [];
	shop.ways.onReplay = () => {
		early.push(read());
		earlyPairs.push(readPair());
	};
	await shop.judged(shop.tryIt(made, { cases: "3" }));
	const [during] = await Promise.all(early);
	expect(during?.pairs.slice(0, 6)).toEqual(first.pairs);
	expect(
		during?.pairs.slice(6).map(({ id, toReplay }) => [id, toReplay]),
	).toEqual([
		["p7", true],
		["p8", true],
		["p9", true],
	]);
	expect(during?.cases).toHaveLength(3);
	const pair = (await Promise.all(earlyPairs)).at(-1);
	expect([pair?.a?.version, pair?.b?.version]).toEqual(["original", "v1"]);
	expect(pair?.judgements).toEqual([]);
	const after = await read();
	expect(after.pairs).toHaveLength(9);
	expect(new Set(after.pairs.map(({ id }) => id))).toEqual(
		new Set(during?.pairs.map(({ id }) => id)),
	);
});

test("F19: every replay is read through the project's reader where a question names one: before it is judged, and left over by the judging; one the reader fails on says why", async () => {
	const shop = shopWith();
	const reader = scriptFileOf(shop.records.project, "readers", "plain");
	mkdirSync(dirname(reader), { recursive: true });
	const writeReader = (body: string) =>
		writeFileSync(reader, `export default ({ nodes }) => { ${body} };`);
	writeReader('return "plain: " + JSON.stringify(nodes[0].output);');
	shop.write(FILE.replace("  better:", "  read: plain\n  better:"));
	await shop.start();
	const opened = async (version: string, id: string | undefined) =>
		(await (
			await replayPairResponse(shop.records, "1", version, id)
		).json()) as PairDetail;
	// no judging panel beside it: replayed, not judged
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	const made = shop.worktree("a", "Monday it comes, thank you");
	await shop.tryIt(made);
	const unjudged = await opened("v1", "p1");
	expect(unjudged.judgements).toEqual([]);
	for (const side of ["a", "b"] as const)
		expect(unjudged.read?.[side]).toEqual([
			{
				readings: ["says when", "kind"],
				text: `plain: ${JSON.stringify(unjudged[side]?.nodes[0]?.output)}`,
			},
		]);

	await shop.judged(shop.tryIt(made));
	const original = (await versionReplaysResponse(
		shop.records,
		"1",
		"original",
	).json()) as ComparisonDetail;
	const rowOf = (replays: number) =>
		original.pairs.find((each) => each.replays?.length === replays)?.id;
	const both = await opened("original", rowOf(2));
	expect(both.read?.a[0]).toHaveProperty(
		"text",
		expect.stringMatching(/^plain: /),
	);
	// the judges read it: theirs, each question once
	expect(both.read?.a.flatMap(({ readings }) => readings).toSorted()).toEqual([
		"kind",
		"says when",
	]);
	const left = await opened("original", rowOf(1));
	expect(left.read?.a).toEqual([
		{
			readings: ["says when", "kind"],
			text: expect.stringMatching(/^plain: /),
		},
	]);

	writeReader("throw new Error('no such field');");
	const failed = await opened("original", rowOf(1));
	expect(failed.read?.a).toEqual([
		{
			readings: ["says when", "kind"],
			leftOut: "reader plain throws: Error: no such field",
		},
	]);
}, 30_000);

test("two criteria read different things of a replay: the page has each text under its criterion, judged or not, the output as it is among them", async () => {
	const shop = shopWith();
	const reader = scriptFileOf(shop.records.project, "readers", "part");
	mkdirSync(dirname(reader), { recursive: true });
	writeFileSync(reader, "export default () => 'the part alone';");
	const own = FILE.replace(
		/( {4}says when: )(.*)\n/,
		"$1{ which: 'Which says it sooner?', read: part }\n",
	);
	expect(own).not.toBe(FILE);
	shop.write(own);
	await shop.start();
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	const made = shop.worktree("a", "Monday it comes, thank you");
	const readOf = async () => {
		const { read } = (await (
			await replayPairResponse(shop.records, "1", "v1", "p1")
		).json()) as PairDetail;
		return read?.a;
	};
	await shop.tryIt(made);
	const both = [
		{ readings: ["says when"], text: "the part alone" },
		{ readings: ["kind"], text: expect.not.stringContaining("the part") },
	];
	expect(await readOf()).toEqual(both);
}, 30_000);

test("a reader's Markdown and another's JSON reach the pair as what they are, before the judging and after it", async () => {
	const shop = shopWith();
	const readers = {
		note: '({ markdown: "**" + nodes[0].output + "**" })',
		// a text in JSON: the stand-in judge reads a line of an output
		field: "({ json: nodes[0].output })",
	};
	for (const [name, gives] of Object.entries(readers)) {
		const file = scriptFileOf(shop.records.project, "readers", name);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, `export default ({ nodes }) => ${gives};`);
	}
	shop.write(
		FILE.replace(
			/( {4}says when: )(.*)\n/,
			"$1{ which: 'Which says it sooner?', read: note }\n",
		).replace(
			/( {4}kind: )(.*)\n/,
			"$1{ which: 'Which is kinder?', read: field }\n",
		),
	);
	await shop.start();
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	const made = shop.worktree("a", "Monday it comes, thank you");
	await shop.tryIt(made);
	const isAsGiven = ({ b, read }: PairDetail) =>
		expect(read?.b).toEqual([
			{
				readings: ["says when"],
				text: `**${outputOf(b)}**`,
				form: "markdown",
			},
			{
				readings: ["kind"],
				text: JSON.stringify(outputOf(b)),
				form: "json",
			},
		]);
	isAsGiven(
		(await (
			await replayPairResponse(shop.records, "1", "v1", "p1")
		).json()) as PairDetail,
	);
	await shop.judged(shop.tryIt(made));
	const [last] = shop.records.comparisons.newest(1);
	const judged = (await (
		await pairDetailResponse(shop.records, `${last?.n}`, "p1")
	).json()) as PairDetail;
	expect(judged.judgements.length).toBeGreaterThan(0);
	isAsGiven(judged);
}, 30_000);

test("F19: a reader that never ends is said over both outputs by the page's server, its answer never cut before", async () => {
	const shop = shopWith();
	const reader = scriptFileOf(shop.records.project, "readers", "stuck");
	mkdirSync(dirname(reader), { recursive: true });
	writeFileSync(reader, "export default () => 'read';");
	shop.write(FILE.replace("  better:", "  read: stuck\n  better:"));
	await shop.start();
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt(shop.worktree("a", "Monday it comes, thank you"));
	writeFileSync(reader, "export default () => { for (;;) {} };");
	const port = freeLoopbackPort();
	const server = serveMachinery({
		folder: shop.folder,
		pagePort: port,
		port,
		secret: "test-secret",
		verbContext: shop.context,
		onStopAsked: () => {},
	});
	try {
		const response = await fetch(
			`http://127.0.0.1:${port}/api/experiments/1/versions/v1/pairs/p1`,
		);
		const { read } = (await response.json()) as PairDetail;
		for (const side of ["a", "b"] as const)
			expect(read?.[side]).toEqual([
				{
					readings: ["says when", "kind"],
					leftOut: "reader stuck failed: took over 5 s",
				},
			]);
	} finally {
		server.stop(true);
	}
}, 60_000);

test("a replay opened from its pair is found in every experiment: its version read in that experiment's own numbering", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.tryIt(shop.worktree("a", "Monday it comes, thank you"));
	const other = join(shop.folder, "other.yaml");
	shop.write(FILE, other);
	await shop.start({}, other);
	// exp:2's v1, kept as the project's v2
	await shop.tryIt(shop.worktree("b", "thank you, on Monday"));
	const port = freeLoopbackPort();
	const server = serveMachinery({
		folder: shop.folder,
		pagePort: port,
		port,
		secret: "test-secret",
		verbContext: shop.context,
		onStopAsked: () => {},
	});
	const read = (path: string) => fetch(`http://127.0.0.1:${port}/api/${path}`);
	try {
		for (const n of [1, 2]) {
			const pair = (await (
				await read(`experiments/${n}/versions/v1/pairs/p1`)
			).json()) as PairDetail;
			for (const side of [pair.a, pair.b]) {
				const name = replayNameOf(side?.id ?? "");
				const response = await read(
					`range/calls?replay=${encodeURIComponent(name)}`,
				);
				expect(response.status).toBe(200);
				const { runs, totals } =
					(await response.json()) as RangeAnswerOf<"calls">;
				// it alone, whatever else the project ran
				expect(runs).toMatchObject([
					{ graphId: "shop", name, status: "success", byBench: true },
				]);
				expect(totals.runs).toBe(1);
				const detail = (await (
					await read(`runs/shop/${encodeURIComponent(name)}`)
				).json()) as RunDetail;
				expect(detail.commit).toBe(side?.commit as string);
				expect(detail.tasks.map(({ node }) => node)).toEqual(
					side?.nodes.map(({ node }) => node) as string[],
				);
			}
			expect(pair.b?.id).toStartWith(`exp:${n}/`);
			expect(pair.b?.version).toBe("v1");
		}
		for (const name of ["", "exp:2~r1~v9~1", "nothing"])
			expect((await read(`range/calls?replay=${name}`)).status).toBe(404);
		// no list of runs has one
		const { runs } = (await (
			await read("range/runs")
		).json()) as RangeAnswerOf<"runs">;
		expect(runs.some(({ name }) => name.startsWith("exp:"))).toBe(false);
	} finally {
		server.stop(true);
	}
});
