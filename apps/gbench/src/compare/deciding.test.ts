// From a comparison to a kept version (node-replay T7): the reader kept on the experiment, decide → confirm on the test
// set → confirmed or not, a keep refused while another waits or on too few cases, reopen; rates with intervals and paired deltas; golden
// samples in the sample shape and their blind check; find a node. Judges and rounds are stubbed: $0.
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionVerdict,
	EXIT,
	type ExperimentsOverview,
	keepsOf,
	type Rubric,
	type RubricCriterion,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { experimentVerbOf } from "../experiment/experiment-verb";
import { comparisonDetailResponse } from "../instance/comparison-route";
import { experimentsOverviewResponse } from "../instance/experiments-route";
import { answerOf } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import { type CaseRecord, Records, type SampleRecord } from "../records";
import { findVerb } from "../runs/find-verb";
import { compareVerbOf, inputWithoutReader } from "./compare-verb";
import { confirmationOf, confirmVerbOf } from "./confirm-verb";
import { decideVerbOf, restingComparison } from "./decide-verb";
import { experimentRatesAnswer } from "./experiment-rates";
import { goldenCheckOf, goldenVerb } from "./golden";
import { rubricChecks } from "./index";

const experimentVerb = experimentVerbOf(rubricChecks);

let now = Date.parse("2026-12-18T12:00:00Z");
const clock = () => {
	now += 1000;
	return new Date(now);
};

const tone: RubricCriterion = {
	name: "tone",
	asks: "Which reads warmer?",
	grader: "pairwise",
	nodes: ["write"],
};
const facts: RubricCriterion = {
	name: "facts",
	asks: "Is every fact backed?",
	grader: "single",
	nodes: ["write"],
	scale: ["none", "few", "half", "most", "all"],
};

function benchOf(
	criteria: RubricCriterion[] = [tone],
	tuningCases = 6,
	v2Says = "warm",
) {
	const home = mkdtempSync(join(tmpdir(), "gbench-deciding-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const rubric: Rubric = { criteria, at: clock().toISOString() };
	const samples: SampleRecord[] = [];
	const caseOf = (name: string, tag: string, thread?: string) =>
		records.cases.add({
			name,
			...(thread ? { thread } : {}),
			tag,
			graph: "agent_js",
			node: "write",
			namespace: "",
			sourceRun: `r-${name}`,
			taskId: `t-${name}`,
			step: 1,
			input: {},
			asNode: "plan",
			configurable: {},
			startedAt: clock().toISOString(),
			calls: 1,
			set: tag === "x" ? "test" : "tuning",
		});
	const add = (id: string, output: string) => {
		const [, caseName = "", version = ""] = id.split("/");
		const sample: SampleRecord = {
			id,
			caseName,
			version,
			commit: "abc1234",
			nodes: [{ node: "write", output }],
			sources: { topic: caseName },
			calls: [],
			cost: 0,
			cache: { read: 0, write: 0 },
			ms: 1,
			at: clock().toISOString(),
		};
		samples.push(sample);
		records.samples.add(sample);
	};
	const experiments = {
		judged: () => ({
			n: 1,
			rubric,
			versions: [{ name: "original", original: true }, { name: "v2" }],
			cases: { tuning: { tag: "t" }, test: { tag: "x" } },
		}),
		samplesOf: (_: Records, __: number, version: string) =>
			samples.filter((each) => each.version === version),
	};
	const context = {
		folder,
		clock,
		authHeader: undefined,
		records,
	} as VerbContext<Records>;
	const ask = (
		verb: VerbRequest["verb"],
		args: string[],
		flags: VerbRequest["flags"] = {},
	) => ({
		verb,
		args,
		flags,
		folder,
	});
	for (const of of Array.from({ length: tuningCases }, (_, i) => `c${i + 1}`)) {
		caseOf(of, "t");
		add(`exp:1/${of}/original/1`, `plain ${of}`);
		add(`exp:1/${of}/v2/1`, `${v2Says} ${of}`);
	}
	for (const of of ["x1", "x2", "x3", "x4", "x5", "x6"]) caseOf(of, "x");
	/** A round on the test cases: each case one sample of each version, `warm` or `cold` on v2. */
	let rounds = 0;
	const roundOf =
		(v2Says: string) =>
		async (_: VerbContext<Records>, request: VerbRequest) => {
			rounds++;
			if (request.flags.dry === true)
				return answerOf(
					context,
					"resend",
					"12 samples · est. $0.0010/sample · nothing sent",
					[],
					EXIT.done,
				);
			for (const of of ["x1", "x2", "x3", "x4", "x5", "x6"])
				if (!samples.some((each) => each.id === `exp:1/${of}/v2/1`)) {
					add(`exp:1/${of}/original/1`, `plain ${of}`);
					add(`exp:1/${of}/v2/1`, `${v2Says} ${of}`);
				}
			return answerOf(context, "resend", "12 samples · $0", [], EXIT.done);
		};
	return {
		home,
		records,
		context,
		add,
		caseOf,
		experiments,
		ask,
		compare: compareVerbOf(experiments),
		decide: decideVerbOf(experiments),
		roundOf,
		rounds: () => rounds,
	};
}

const stateOf = (answer: VerbAnswer) =>
	(answer.data as { comparison: ComparisonState }).comparison;

/** How a stub judge ranks an output: warm over plain over cold. */
const RANK = ["cold", "plain", "warm"];
const rankOf = (text: string | undefined) =>
	RANK.findIndex((word) => text?.toLowerCase().startsWith(word));

/** Every pairwise judge picks the higher-ranked output (tie when equal); every single grader grades `warm` 5, else 3. */
function judgeAll(files: { path: string; answers: string }[]) {
	for (const file of files) {
		const text = readFileSync(file.path, "utf8");
		const pairs = [
			...text.matchAll(
				/^(p-[0-9a-f]{8})\n {2}output A:\n {4}(.*)\n {2}output B:\n {4}(.*)$/gm,
			),
		].map(([, id, a, b]) => {
			const apart = rankOf(a) - rankOf(b);
			return JSON.stringify({
				pair: id,
				why: "stub",
				pick: apart > 0 ? "A" : apart < 0 ? "B" : "tie",
			});
		});
		const replies = [
			...text.matchAll(/^(r-[0-9a-f]{8})\n {2}output:\n {4}(.*)$/gm),
		].map(([, id, shown]) =>
			JSON.stringify({
				reply: id,
				why: "stub",
				grade: shown?.startsWith("warm") ? 5 : 3,
			}),
		);
		writeFileSync(file.answers, [...pairs, ...replies].join("\n"));
	}
}

test("the first reader given is kept for every later compare; a compare's flag overrides it for that compare", async () => {
	const bench = benchOf();
	const readers = join(bench.records.project.recordsFolder, "readers");
	mkdirSync(readers, { recursive: true });
	writeFileSync(
		join(readers, "lines.mjs"),
		"export default ({ nodes }) => nodes.map((n) => n.output).join('\\n');",
	);
	writeFileSync(
		join(readers, "upper.mjs"),
		"export default ({ nodes }) => nodes.map((n) => n.output.toUpperCase()).join('\\n');",
	);
	const first = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"], { reader: "lines" }),
	);
	expect(stateOf(first).n).toBe(1);
	const kept = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"], { again: true }),
	);
	expect(bench.records.comparisons.get(stateOf(kept).n)?.setup.reader).toBe(
		"lines",
	);
	const over = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"], { again: true, reader: "upper" }),
	);
	expect(bench.records.comparisons.get(stateOf(over).n)?.setup.reader).toBe(
		"upper",
	);
	expect(readFileSync(stateOf(over).files[0]?.path ?? "", "utf8")).toContain(
		"WARM C1",
	);
	const after = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"], { again: true }),
	);
	expect(bench.records.comparisons.get(stateOf(after).n)?.setup.reader).toBe(
		"lines",
	);
});

test("decide keep rests on a comparison judged whole; confirm on the test set records confirmed; another keep waits for it", async () => {
	const bench = benchOf([tone, facts]);
	const noComparison = await bench.decide(
		bench.context,
		bench.ask("decide", ["v2", "keep", "warmer"]),
	);
	expect(noComparison.exit).toBe(2);
	const drawn = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	const early = await bench.decide(
		bench.context,
		bench.ask("decide", ["v2", "keep", "warmer"]),
	);
	expect(early.text).toContain("still waits for its judges");
	judgeAll(stateOf(drawn).files);
	const confirm = confirmVerbOf(bench.experiments, bench.roundOf("warm"));
	const notKept = await confirm(bench.context, bench.ask("confirm", ["v2"]));
	expect(notKept.text).toContain("v2 is not kept");
	const kept = await bench.decide(
		bench.context,
		bench.ask("decide", ["v2", "keep", "warmer, facts backed"]),
	);
	expect(kept.exit).toBe(0);
	expect(kept.next).toEqual(["gbench confirm v2 --dry"]);
	const dry = await confirm(
		bench.context,
		bench.ask("confirm", ["v2"], { dry: true }),
	);
	expect(dry.text).toContain("nothing sent");
	expect(bench.records.comparisons.of(1)).toHaveLength(1);
	const waiting = await confirm(bench.context, bench.ask("confirm", ["v2"]));
	expect(waiting.text).toContain("waits for its judges");
	const fresh = bench.records.comparisons.of(1).at(-1);
	expect(fresh?.setup.set).toBe("test");
	expect(fresh?.setup.pairs.map((pair) => pair.case)).toEqual([
		"x1",
		"x2",
		"x3",
		"x4",
		"x5",
		"x6",
	]);
	judgeAll(fresh?.setup.files ?? []);
	const done = await confirm(bench.context, bench.ask("confirm", ["v2"]));
	expect(done.text).toContain("v2's keep confirmed");
	expect(bench.records.decisions.of(1).map((each) => each.kind)).toEqual([
		"keep",
		"confirmed",
	]);
	const again = await confirm(bench.context, bench.ask("confirm", ["v2"]));
	expect(again.text).toContain("confirmed already");
});

test("NEW-18: no decision on the newest comparison while its judges are out, nor on another comparison's grounds", async () => {
	const bench = benchOf([tone]);
	const first = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	judgeAll(stateOf(first).files);
	const second = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"], { again: true }),
	);
	expect(stateOf(second).n).toBe(2);
	for (const kind of ["continue", "keep", "drop"]) {
		const early = await bench.decide(
			bench.context,
			bench.ask("decide", ["v2", kind, "compare:1 read warmer"]),
		);
		expect(early.exit).toBe(2);
		expect(early.text).toContain("compare:2 still waits for its judges");
		expect(early.next).toEqual(["gbench compare original v2"]);
	}
	expect(bench.records.decisions.of(1)).toHaveLength(0);
	judgeAll(stateOf(second).files);
	const cited = await bench.decide(
		bench.context,
		bench.ask("decide", ["v2", "continue", "compare:1 read warmer"]),
	);
	expect(cited.exit).toBe(2);
	expect(cited.text).toContain("rests on compare:2");
	const own = await bench.decide(
		bench.context,
		bench.ask("decide", ["v2", "continue", "compare:2 reads warmer"]),
	);
	expect(own.exit).toBe(0);
	expect(own.text).toContain("on compare:2");
	expect(bench.records.decisions.of(1).map((each) => each.comparison)).toEqual([
		2,
	]);
});

test("a keep the test set does not bear out is not confirmed; a drop after it withdraws the keep", async () => {
	const bench = benchOf();
	const drawn = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	judgeAll(stateOf(drawn).files);
	await bench.decide(
		bench.context,
		bench.ask("decide", ["v2", "keep", "warmer"]),
	);
	const confirm = confirmVerbOf(bench.experiments, bench.roundOf("cold"));
	await confirm(bench.context, bench.ask("confirm", ["v2"]));
	judgeAll(bench.records.comparisons.of(1).at(-1)?.setup.files ?? []);
	const found = await confirm(bench.context, bench.ask("confirm", ["v2"]));
	expect(found.text).toContain("v2's keep not confirmed");
	expect(found.text).toContain("worse on the test set: tone");
	// the page: each comparison with the decision that rests on it, the confirmation marked, what got worse named
	const { records } = bench;
	records.experiments.add({
		question: "warmer?",
		setup: {
			oks: [],
			versions: ["original", "v2"],
			cases: { tuning: "t", test: "x" },
		},
	});
	const overview = (await experimentsOverviewResponse(
		records,
	).json()) as ExperimentsOverview;
	const [shown] = overview.nodes[0]?.experiments ?? [];
	expect(shown?.comparisons).toMatchObject([
		{ n: 2, set: "test", decided: { kind: "not confirmed" } },
		{ n: 1, decided: { kind: "keep", reason: "warmer" } },
	]);
	expect(shown?.comparisons[1]).not.toHaveProperty("set");
	expect(shown?.versions[1]).toMatchObject({ name: "v2", kept: true });
	const detail = (await comparisonDetailResponse(
		records,
		"1",
	).json()) as ComparisonDetail;
	expect(detail.standings[1]?.worse).toEqual([
		{ reading: "tone", on: "test set" },
	]);
	const drop = await bench.decide(
		bench.context,
		bench.ask("decide", ["v2", "drop", "cold on the test set"]),
	);
	expect(drop.exit).toBe(0);
	expect(bench.records.decisions.of(1).map((each) => each.kind)).toEqual([
		"keep",
		"not confirmed",
		"drop",
	]);
});

test("a second look at the test cases is read stricter, the first one left as it was", async () => {
	const bench = benchOf([tone]);
	const drawn = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	expect(drawn.text).toContain(
		"1 version tried · about 1 in 40 reads better on a criterion by chance · 95 % intervals",
	);
	judgeAll(stateOf(drawn).files);
	const confirm = confirmVerbOf(bench.experiments, bench.roundOf("cold"));
	const keep = () =>
		bench.decide(bench.context, bench.ask("decide", ["v2", "keep", "warmer"]));
	await keep();
	await confirm(bench.context, bench.ask("confirm", ["v2"]));
	const first = bench.records.comparisons.of(1).at(-1);
	expect(first?.setup).toMatchObject({ look: 1, confidence: 0.95 });
	judgeAll(first?.setup.files ?? []);
	await confirm(bench.context, bench.ask("confirm", ["v2"]));
	await keep();
	// six threads are too few for a second look: said before anything is sent
	const rounds = bench.rounds();
	const tooFew = await confirm(
		bench.context,
		bench.ask("confirm", ["v2"], { again: true }),
	);
	expect(tooFew.exit).toBe(EXIT.refused);
	expect(tooFew.text).toBe(
		"v2 cannot be confirmed on the test set, look 2 at the test cases, 97.5 % intervals: x has 6 cases: a verdict needs 7, record 1 more thread; nothing is sent",
	);
	expect(tooFew.next).toEqual([
		"gbench lab --from-runs agent_js --node write --tag x",
	]);
	expect(bench.rounds()).toBe(rounds);
	bench.caseOf("x7", "x");
	bench.add("exp:1/x7/original/1", "plain x7");
	bench.add("exp:1/x7/v2/1", "cold x7");
	const second = await confirm(
		bench.context,
		bench.ask("confirm", ["v2"], { again: true }),
	);
	expect(second.text).toContain("look 2 at the test cases · 97.5 % intervals");
	expect(bench.records.comparisons.get(first?.n ?? 0)?.setup).toEqual(
		first?.setup as never,
	);
});

test("with no test cases a keep is confirmed on fresh samples of the tuning ones, none a comparison read, and says so", async () => {
	const bench = benchOf([tone]);
	const judged = () => {
		const { cases, ...experiment } = bench.experiments.judged();
		return { ...experiment, cases: { tuning: cases.tuning } };
	};
	const reads = { ...bench.experiments, judged };
	const { records, context, ask } = bench;
	const compared = await compareVerbOf(reads)(
		context,
		ask("compare", ["original", "v2"]),
	);
	judgeAll(stateOf(compared).files);
	await decideVerbOf(reads)(context, ask("decide", ["v2", "keep", "warmer"]));
	const asked: VerbRequest["flags"][] = [];
	let k = 1;
	const names = ["c1", "c2", "c3", "c4", "c5", "c6"];
	const confirm = confirmVerbOf(reads, async (_, request) => {
		asked.push(request.flags);
		k++;
		for (const of of names) {
			bench.add(`exp:1/${of}/original/${k}`, `plain ${of} again`);
			bench.add(`exp:1/${of}/v2/${k}`, `warm ${of} again`);
		}
		return answerOf(context, "resend", "12 samples · $0", [], EXIT.done);
	});
	const waiting = await confirm(context, ask("confirm", ["v2"]));
	expect(asked).toMatchObject([{ tag: "t", missing: true }]);
	expect(waiting.text).toContain(
		"on fresh samples of the tuning cases waits for its judges",
	);
	const fresh = records.comparisons.of(1).at(-1);
	expect(fresh?.setup.set).toBe("fresh");
	expect(
		fresh?.setup.pairs
			.flatMap(({ a, b }) => [a, b])
			.every((id) => id.endsWith("/2")),
	).toBe(true);
	judgeAll(fresh?.setup.files ?? []);
	const done = await confirm(context, ask("confirm", ["v2"]));
	expect(done.text).toContain("v2's keep confirmed");
	expect(done.text).toContain(
		"better again on fresh samples of the tuning cases: tone",
	);
	// asked again it sends nothing more, and a decision still rests on the first comparison
	expect(asked).toHaveLength(1);
	expect(records.comparisons.of(1)).toHaveLength(2);
	expect(restingComparison(records, judged() as never, "v2")?.n).toBe(1);
	// kept and confirmed once more, the second try is read stricter
	await decideVerbOf(reads)(context, ask("decide", ["v2", "keep", "warmer"]));
	names.push("c7");
	bench.caseOf("c7", "t");
	const second = await confirm(
		context,
		ask("confirm", ["v2"], { again: true }),
	);
	expect(records.comparisons.of(1).at(-1)?.setup).toMatchObject({
		judging: 2,
		confidence: 0.975,
		least: 7,
	});
	expect(second.text).toContain("try 2 at confirming it");
});

test("a version that reads worse or breaches a guardrail is kept on the person's own words alone, which stay with the keep", async () => {
	const bench = benchOf([{ ...tone, guardrail: ["write"] }], 6, "cold");
	const { records, context, ask } = bench;
	const compared = await bench.compare(
		context,
		ask("compare", ["original", "v2"]),
	);
	judgeAll(stateOf(compared).files);
	const keep = (flags = {}) =>
		bench.decide(context, ask("decide", ["v2", "keep", "shorter"], flags));
	for (const flags of [{}, { ok: " " }]) {
		const refused = await keep(flags);
		expect(refused.exit).toBe(EXIT.refused);
		expect(refused.text).toContain(
			"v2: worse on tone (compare:1), guardrail breached on tone (compare:1): only the person keeps it",
		);
		expect(refused.next).toEqual([
			"gbench decide v2 keep shorter --ok '<their words>'",
		]);
	}
	expect(records.decisions.of(1)).toEqual([]);
	expect((await keep({ ok: "I prefer it cold" })).exit).toBe(EXIT.done);
	expect(records.decisions.of(1)).toMatchObject([
		{ kind: "keep", words: "I prefer it cold" },
	]);
	expect(keepsOf(records.decisions.of(1))).toMatchObject([
		{ words: "I prefer it cold" },
	]);
	// another kind of decision needs none
	expect(
		(await bench.decide(context, ask("decide", ["v2", "drop", "colder"]))).exit,
	).toBe(EXIT.done);
});

test("a comparison stays with the rubric that judged it; a keep and its confirmation rest on the one in force", async () => {
	const bench = benchOf([tone]);
	const { records, context, ask } = bench;
	let rubrics = 1;
	let criteria = [tone];
	const reads = {
		...bench.experiments,
		judged: () => ({
			...bench.experiments.judged(),
			rubric: { criteria, at: "" },
			rubrics: Array(rubrics).fill({}),
		}),
	};
	const compare = (flags = {}) =>
		compareVerbOf(reads)(context, ask("compare", ["original", "v2"], flags));
	const decide = () =>
		decideVerbOf(reads)(context, ask("decide", ["v2", "keep", "warmer"]));
	const first = stateOf(await compare());
	rubrics = 2;
	criteria = [{ ...tone, asks: "Which would you send?" }];
	// with its judges still, it ends under the rubric it began with
	expect((await compare()).text).toContain(
		"was drawn under rubric 1 and ends under it",
	);
	judgeAll(first.files);
	const refused = await compare();
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain(
		"rubric 2 is in force: judge the same samples under it, nothing is sent",
	);
	expect(refused.next).toEqual(["gbench compare original v2 --again"]);
	expect((await decide()).next).toEqual(["gbench compare original v2 --again"]);
	const second = stateOf(await compare({ again: true }));
	expect([first.rubric, second.rubric]).toEqual([1, 2]);
	expect(second.tried).toBe(first.tried as number);
	expect(readFileSync(second.files[0]?.path ?? "", "utf8")).toContain(
		"Which would you send?",
	);
	judgeAll(second.files);
	expect((await decide()).exit).toBe(EXIT.done);
	rubrics = 3;
	const confirm = confirmVerbOf(reads, bench.roundOf("warm"));
	const late = await confirm(context, ask("confirm", ["v2"]));
	expect(late.text).toContain("under rubric 2: judge it under rubric 3");
	expect(bench.rounds()).toBe(0);
	expect(records.comparisons.get(first.n)?.setup.criteria).toEqual([tone]);
});

test("a keep waiting for its confirmation refuses a keep of another version", async () => {
	const bench = benchOf();
	const drawn = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	judgeAll(stateOf(drawn).files);
	await bench.decide(
		bench.context,
		bench.ask("decide", ["v2", "keep", "warmer"]),
	);
	bench.records.decisions.add(1, {
		version: "v3",
		kind: "continue",
		reason: "x",
	});
	const withV3 = {
		...bench.experiments,
		judged: () => ({
			...bench.experiments.judged(),
			versions: [
				{ name: "original", original: true },
				{ name: "v2" },
				{ name: "v3" },
			],
		}),
		samplesOf: (records: Records, n: number, version: string) =>
			bench.experiments.samplesOf(
				records,
				n,
				version === "v3" ? "v2" : version,
			),
	};
	const compareV3 = compareVerbOf(withV3);
	const v3 = await compareV3(
		bench.context,
		bench.ask("compare", ["original", "v3"]),
	);
	judgeAll(stateOf(v3).files);
	const refused = await decideVerbOf(withV3)(
		bench.context,
		bench.ask("decide", ["v3", "keep", "also warm"]),
	);
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("v2's keep waits for its confirmation");
});

test("an ended experiment reopens; one open at a time", async () => {
	const bench = benchOf();
	const ended = bench.records.experiments.add({
		question: "q1",
		setup: { oks: [] },
	});
	bench.records.experiments.state(ended.n, "ended");
	const reopened = await experimentVerb(
		bench.context,
		bench.ask("experiment", [`exp:${ended.n}`], { reopen: true }),
	);
	expect(reopened.text).toContain(`exp:${ended.n} reopened`);
	expect(bench.records.experiments.get(ended.n)?.state).toBe("running");
	const other = bench.records.experiments.add({
		question: "q2",
		setup: { oks: [] },
	});
	bench.records.experiments.state(other.n, "ended");
	const refused = await experimentVerb(
		bench.context,
		bench.ask("experiment", [`exp:${other.n}`], { reopen: true }),
	);
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("one experiment at a time");
});

test("rates: per criterion the win rate with its interval, then every case's paired delta, lowest first; --tag", async () => {
	const bench = benchOf();
	const drawn = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	judgeAll(stateOf(drawn).files);
	const rates = experimentRatesAnswer(
		bench.context,
		bench.ask("rates", ["exp:1"]),
		bench.experiments,
	);
	expect(rates.text).toContain(
		"tone (pairwise): v2 wins 100 % [79 %, 100 %] · better · 6 cases",
	);
	expect(rates.text).toContain("paired Δ, lowest first: c1 +1.00, c2 +1.00");
	const none = experimentRatesAnswer(
		bench.context,
		bench.ask("rates", ["exp:1"], { tag: "x" }),
		bench.experiments,
	);
	expect(none.text).toContain("cases tagged x · 0 pairs");
});

test("golden samples in the sample shape: stored and approved, a wrong one refused; graded blind, each passing within one or failing", async () => {
	const bench = benchOf([facts]);
	const wrong = await goldenVerb(bench.context, {
		...bench.ask("golden", ["in.json"], { why: "set" }),
		inputText: JSON.stringify([
			{
				id: "g1",
				nodes: [{ node: "write", output: "x" }],
				expect: { facts: 7 },
				why: "w",
			},
		]),
	});
	expect(wrong.exit).toBe(2);
	expect(wrong.text).toContain("sample g1: expect");
	const stored = await goldenVerb(bench.context, {
		...bench.ask("golden", ["in.json"], { why: "set" }),
		inputText: JSON.stringify([
			{
				id: "g-warm",
				nodes: [{ node: "write", output: "warm and backed" }],
				expect: { facts: 5 },
				why: "all backed",
			},
			{
				id: "g-plain",
				nodes: [{ node: "write", output: "plain claims" }],
				expect: { facts: 1 },
				why: "nothing backed",
			},
		]),
	});
	expect(stored.text).toContain("2 stored");
	const fromSample = await goldenVerb(
		bench.context,
		bench.ask("golden", ["exp:1/c1/v2/1"], {
			expect: '{"facts":5}',
			why: "a real one",
		}),
	);
	expect(fromSample.text).toContain("exp-1-c1-v2-1 (c1): facts 5");
	const check = goldenCheckOf(bench.experiments);
	const unapproved = await check(
		bench.context,
		bench.ask("golden", [], { golden: true }),
	);
	expect(unapproved.text).toContain("not approved");
	await goldenVerb(
		bench.context,
		bench.ask("golden", [], { ok: "looks right" }),
	);
	const files = await check(
		bench.context,
		bench.ask("golden", [], { golden: true }),
	);
	expect(files.text).toContain("0/9 grades in · 3 judges a sample");
	const judgeFiles = judgeFilesOf(files.text);
	expect(judgeFiles).toHaveLength(3);
	judgeAll(
		judgeFiles.map((path) => ({
			path,
			answers: path.replace(/\.txt$/, ".jsonl"),
		})),
	);
	const graded = await check(
		bench.context,
		bench.ask("golden", [], { golden: true }),
	);
	expect(graded.text).toContain(
		"facts: matched 6/9 · within one 6/9 · 3 judges a sample",
	);
	expect(graded.text).toContain(
		"g-plain fails with judge 3: graded 3, earns 1",
	);
});

const judgeFilesOf = (text: string) =>
	[...text.matchAll(/^ {4}(\S+\.txt)$/gm)].map(([, path]) => path as string);

test("find: a sample's node holding the text, by output or name; --node keeps that node's", async () => {
	const bench = benchOf();
	const found = await findVerb(bench.context, bench.ask("find", ["warm c3"]));
	expect(found.text).toContain('1 sample node holds "warm c3"');
	expect(found.text).toContain("exp:1/c3/v2/1  write  warm c3");
	const byName = await findVerb(
		bench.context,
		bench.ask("find", ["write"], { node: "write" }),
	);
	expect(byName.text).toContain("12 sample nodes hold");
	const other = await findVerb(
		bench.context,
		bench.ask("find", ["warm c3"], { node: "plan" }),
	);
	expect(other.text).not.toContain("sample node");
});

test("cases no verdict can come from: no judge is asked, said with what is counted and needed, every criterion too few cases; --judge-anyway asks them", async () => {
	const bench = benchOf([tone, { ...facts, guardrail: ["write"] }], 2);
	const { context, ask, compare, records } = bench;
	const held = await compare(context, ask("compare", ["original", "v2"]));
	expect(held.text).toStartWith(
		"2 cases: a verdict needs 6, record 4 more threads; no judge is asked, --judge-anyway asks them\ncompare:1 · exp:1 · original vs v2 · 2 pairs · no judge",
	);
	expect(held.text).not.toContain("not judged yet");
	expect(held.text).not.toContain("answered");
	expect(held.next).toEqual([
		"gbench lab --from-runs agent_js --node write --tag t",
		"gbench show compare:1",
	]);
	expect(stateOf(held).verdicts).toMatchObject([
		{ standing: "too few cases", n: 2, cases: 2, needed: 6 },
		{ standing: "too few cases", guardrail: "not checked" },
	]);
	expect(existsSync(records.comparisons.get(1)?.setup.folder ?? "")).toBe(
		false,
	);
	const again = await compare(
		context,
		ask("compare", ["original", "v2"], { again: true }),
	);
	expect(stateOf(again).files).toEqual([]);
	// a keep says the cases first, not the guardrail no one could check
	const kept = await bench.decide(
		context,
		ask("decide", ["v2", "keep", "warmer"]),
	);
	expect(kept.text).toContain("compare:2 has too few cases on tone, 2 cases");
	const asked = await compare(
		context,
		ask("compare", ["original", "v2"], { "judge-anyway": true }),
	);
	expect(asked.text).toContain(
		"compare:2 drawn again: no judge had answered, and they are asked now\n2 cases: a verdict needs 6, record 4 more threads; whatever its judges answer, no criterion has one",
	);
	expect(stateOf(asked).files.length).toBeGreaterThan(0);
	// enough cases since: judged without being told to, two turns of one conversation counted as one
	for (const of of ["c3", "c4", "c5", "c6", "c7"]) {
		bench.caseOf(of, "t", of === "c6" || of === "c7" ? "one" : undefined);
		bench.add(`exp:1/${of}/original/1`, `plain ${of}`);
		bench.add(`exp:1/${of}/v2/1`, `warm ${of}`);
	}
	const enough = await compare(
		context,
		ask("compare", ["original", "v2"], { again: true }),
	);
	expect(enough.text).toContain(" · 7 pairs · 7 cases from 6 threads · judges");
	expect(enough.text).not.toContain("record");
	expect(stateOf(enough).files.length).toBeGreaterThan(0);
});

test("the 2-identical-cases trap: too few cases, its intervals not zero-width; decide keep refused with what to do", async () => {
	const bench = benchOf([tone, facts], 2);
	const drawn = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"], { "judge-anyway": true }),
	);
	judgeAll(stateOf(drawn).files);
	const read = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	const [onTone, onFacts] = stateOf(read).verdicts;
	expect(onTone?.n).toBe(2);
	expect(onTone?.standing).toBe("too few cases");
	expect(onTone?.winRate?.value).toBe(1);
	// two cases that agree say nothing firm of the others
	expect(onTone?.winRate?.low).toBe(0);
	expect(onFacts?.standing).toBe("too few cases");
	expect(onFacts?.difference?.value).toBe(2);
	expect(
		(onFacts?.difference?.high ?? 0) - (onFacts?.difference?.low ?? 0),
	).toBeGreaterThan(0);
	expect(read.text).toContain("v2 too few cases (2 cases, 6 needed)");
	const rates = experimentRatesAnswer(
		bench.context,
		bench.ask("rates", ["exp:1"]),
		bench.experiments,
	);
	expect(rates.text).toContain("· too few cases (2 cases, 6 needed) · 2 cases");
	const kept = await bench.decide(
		bench.context,
		bench.ask("decide", ["v2", "keep", "warmer"]),
	);
	expect(kept.exit).toBe(2);
	expect(kept.text).toContain(
		"has too few cases on tone, 2 cases: a verdict needs 6, record 4 more threads; facts, 2 cases: a verdict needs 6, record 4 more threads",
	);
	expect(kept.next).toEqual([
		"gbench lab --from-runs agent_js --node write --tag t",
		"gbench compare original v2",
	]);
	expect(bench.records.decisions.of(1)).toHaveLength(0);
});

test("NEW-19: every pair identical reads tied, no judge, no win rate or interval", async () => {
	const bench = benchOf([tone], 6, "plain");
	const drawn = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	const [verdict] = stateOf(drawn).verdicts;
	expect(verdict?.identical).toBe(6);
	expect(verdict?.standing).toBe("tied");
	expect(verdict?.winRate).toBeUndefined();
	expect(drawn.text).toContain(
		"tone (pairwise, write): 6 pairs identical · tied",
	);
	expect(drawn.text).not.toContain("wins");
	expect(drawn.text).not.toContain("0/0");
});

test("6 identical wins read better, the interval sane; 5 are too few", async () => {
	const five = benchOf([tone], 5);
	const few = await five.compare(
		five.context,
		five.ask("compare", ["original", "v2"]),
	);
	judgeAll(stateOf(few).files);
	const ofFive = await five.compare(
		five.context,
		five.ask("compare", ["original", "v2"]),
	);
	expect(stateOf(ofFive).verdicts[0]).toMatchObject({
		standing: "too few cases",
		needed: 6,
	});
	const bench = benchOf([tone, facts], 6);
	const drawn = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	judgeAll(stateOf(drawn).files);
	const read = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	const [onTone, onFacts] = stateOf(read).verdicts;
	expect(onTone?.standing).toBe("better");
	expect(onTone?.winRate?.low).toBeCloseTo(1 - 2.571 / 12, 3);
	expect(onTone?.winRate?.high).toBe(1);
	expect(onFacts?.standing).toBe("better");
	// 6 cases each +2 points: the variance floored at 1² / 6, t(5) 2.571 → ±0.4285
	expect(onFacts?.difference?.low).toBeCloseTo(2 - 2.571 / 6, 3);
	expect(onFacts?.difference?.high).toBeCloseTo(2 + 2.571 / 6, 3);
});

test("confirm cannot confirm on a criterion the test set reads on too few cases", () => {
	const verdict = (standing: CriterionVerdict["standing"], n: number) =>
		({
			reading: "tone",
			standing,
			n,
			cases: n,
			needed: 6,
			deltas: [],
		}) as unknown as CriterionVerdict;
	expect(
		confirmationOf([verdict("better", 6)], [verdict("too few cases", 3)]),
	).toEqual({
		found: "not confirmed",
		why: "the test set: tone too few cases (3 cases, 6 needed)",
	});
});

test("SK-3: a criterion asking about the input, with no reader, warns once; a reader or other words, none", async () => {
	const fit: RubricCriterion = {
		name: "fit",
		asks: "Does the answer fit the question asked?",
		grader: "pairwise",
		nodes: ["write"],
	};
	const bench = benchOf([tone, fit]);
	const drawn = await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"]),
	);
	expect(drawn.text).toContain(
		"warning: fit asks about the input, but no reader is set",
	);
	expect(inputWithoutReader({ reader: "lines", criteria: [fit] })).toEqual([]);
	expect(inputWithoutReader({ criteria: [tone] })).toEqual([]);
});

test("judged again on the same samples each judging is read stricter; another rubric starts its own count", async () => {
	const bench = benchOf([tone], 8);
	const again = async (flags = { again: true }) => {
		const drawn = await bench.compare(
			bench.context,
			bench.ask("compare", ["original", "v2"], flags),
		);
		judgeAll(stateOf(drawn).files);
		const read = await bench.compare(
			bench.context,
			bench.ask("compare", ["original", "v2"]),
		);
		return { state: stateOf(read), text: read.text };
	};
	const first = await again();
	expect(first.state.judging).toBeUndefined();
	const second = await again();
	expect(second.state).toMatchObject({ judging: 2, confidence: 0.975 });
	expect(second.state.verdicts[0]).toMatchObject({ needed: 7, n: 8 });
	expect(second.text).toContain(
		"judging 2 of the same samples · 97.5 % intervals",
	);
	// drawn and never answered, it was no judging
	await bench.compare(
		bench.context,
		bench.ask("compare", ["original", "v2"], { again: true }),
	);
	expect((await again()).state).toMatchObject({
		judging: 3,
		confidence: 0.9875,
	});
	const { judged } = bench.experiments;
	bench.experiments.judged = () => ({ ...judged(), rubrics: [{}, {}] });
	const anew = await again();
	expect(anew.state.judging).toBeUndefined();
	expect(anew.state.confidence).toBe(0.95);
});

test("a keep rests on the whole rubric: never on --targets or --checks-only, and a later partial look does not replace it", async () => {
	const short: RubricCriterion = {
		name: "short",
		asks: "Short?",
		grader: "programmatic",
		nodes: ["write"],
		check: "words -9 --node write",
		guardrail: ["write"],
	};
	const bench = benchOf([tone, short], 8);
	const { context, ask } = bench;
	const compare = async (flags: VerbRequest["flags"]) => {
		const line = ask("compare", ["original", "v2"], flags);
		judgeAll(stateOf(await bench.compare(context, line)).files);
	};
	const keep = () =>
		bench.decide(context, ask("decide", ["v2", "keep", "warmer"]));
	await compare({ targets: "tone" });
	const partial = await keep();
	expect(partial.exit).toBe(EXIT.refused);
	expect(partial.text).toContain(
		"compare:1 did not judge short (a guardrail): a keep rests on a comparison of the whole rubric",
	);
	expect(partial.next).toEqual(["gbench compare original v2 --again"]);
	await compare({ again: true });
	await bench.compare(
		context,
		ask("compare", ["original", "v2"], { "checks-only": true }),
	);
	expect((await keep()).text).toContain("v2: keep on compare:2");
});

test("a confirmation reads the whole rubric, and says what got worse beside what it confirms", async () => {
	const verdict = (reading: string, standing: string, guardrail?: string) =>
		({ reading, standing, guardrail, n: 8 }) as unknown as CriterionVerdict;
	const kept = [
		verdict("tone", "better"),
		verdict("kind", "no clear difference"),
	];
	expect(
		confirmationOf(kept, [verdict("tone", "better"), verdict("kind", "worse")]),
	).toEqual({
		found: "confirmed",
		why: "better again on the test set: tone; worse: kind",
	});
	expect(
		confirmationOf(kept, [
			verdict("tone", "better"),
			verdict("facts", "not judged yet", "not checked"),
		]),
	).toEqual({
		found: "not confirmed",
		why: "guardrail not checked on the test set: facts",
	});
});

test("a worse stands: judged again until it is gone, or read in a partial comparison, it is named and needs the person's words", async () => {
	const bench = benchOf([tone, { ...facts, guardrail: ["write"] }], 8);
	const { context, ask, records } = bench;
	/** Every judge answers `pick` and `grade` whatever it reads. */
	const judged = async (
		flags: VerbRequest["flags"],
		rank: (shown: string) => number,
	) => {
		const { files } = stateOf(
			await bench.compare(context, ask("compare", ["original", "v2"], flags)),
		);
		for (const { path, answers } of files) {
			const text = readFileSync(path, "utf8");
			writeFileSync(
				answers,
				[
					...[
						...text.matchAll(
							/^(p-\w+)\n {2}output A:\n {4}(.*)\n {2}output B:\n {4}(.*)$/gm,
						),
					].map(([, pair, a = "", b = ""]) => ({
						pair,
						pick: rank(a) > rank(b) ? "A" : rank(a) < rank(b) ? "B" : "tie",
					})),
					...[...text.matchAll(/^(r-\w+)\n {2}output:\n {4}(.*)$/gm)].map(
						([, reply, shown = ""]) => ({ reply, grade: 3 + rank(shown) }),
					),
				]
					.map((each) => JSON.stringify(each))
					.join("\n"),
			);
		}
	};
	const isV2 = (shown: string) => shown.startsWith("warm");
	const keep = (flags = {}) =>
		bench.decide(context, ask("decide", ["v2", "keep", "its figures"], flags));
	await judged({}, (shown) => (isV2(shown) ? -1 : 0));
	await judged({ again: true }, (shown) => (isV2(shown) ? 1 : 0));
	const washed = await keep();
	expect(washed.exit).toBe(EXIT.refused);
	expect(washed.text).toContain(
		"v2: worse on tone (compare:1), worse on facts (compare:1), guardrail breached on facts (compare:1): only the person keeps it",
	);
	const kept = await keep({ ok: "I read them myself" });
	expect(kept.exit).toBe(EXIT.done);
	expect(kept.text).toContain(
		"it rests on a judge the person's labels do not bear out: tone not checked yet, facts not checked yet",
	);
	// read since it was kept, on facts alone: the words did not cover it
	const confirm = confirmVerbOf(bench.experiments, bench.roundOf("warm"));
	await judged({ again: true, targets: "facts" }, (shown) =>
		isV2(shown) ? -1 : 0,
	);
	const refused = await confirm(context, ask("confirm", ["v2"]));
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain("worse on facts (compare:3)");
	expect(refused.text).not.toContain("compare:1");
	expect(records.decisions.of(1)).toHaveLength(1);
});

test("a version's cases that were not replayed are said beside the verdicts, and a keep waits for them or for the person's words", async () => {
	const bench = benchOf([tone], 8);
	const { context, ask, records } = bench;
	records.experiments.add({
		question: "warmer?",
		setup: {
			oks: [],
			versions: ["original", "v2"],
			cases: { tuning: "t", test: "x" },
			asked: { "t/original": 2, "t/v2": 2 },
			tooLong: { "t/v2": 24, "x/v2": 3 },
		},
	});
	// cases the original answered, v2 not yet: two with no sample, one short of its second
	for (const of of ["c9", "c10"]) {
		records.cases.add({
			...(records.cases.get("c1") as CaseRecord),
			name: of,
			sourceRun: of,
			taskId: of,
		});
		bench.add(`exp:1/${of}/original/1`, `plain ${of}`);
	}
	for (const of of ["c1", "c2", "c3", "c4", "c5", "c6", "c7"])
		bench.add(`exp:1/${of}/v2/2`, `warm again ${of}`);
	for (const of of [
		"c1",
		"c2",
		"c3",
		"c4",
		"c5",
		"c6",
		"c7",
		"c8",
		"c9",
		"c10",
	])
		bench.add(`exp:1/${of}/original/2`, `plain again ${of}`);
	const line = ask("compare", ["original", "v2"]);
	const drawn = await bench.compare(context, line);
	expect(drawn.text).toContain("v2: 2 of 10 cases missing, 1 short of samples");
	// sent again or not, the replays that hung are said
	expect(drawn.text).toContain("\n  v2: 24 replays ran too long:");
	// to send before a judge is asked
	expect(drawn.next[0]).toBe(
		"gbench resend --tag t --versions v2 --n 2 --missing",
	);
	judgeAll(stateOf(drawn).files);
	expect((await bench.compare(context, line)).next.join()).not.toContain(
		"--missing",
	);
	const keep = (flags = {}) =>
		bench.decide(context, ask("decide", ["v2", "keep", "warmer"], flags));
	const refused = await keep();
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain(
		"v2: 2 of 10 cases missing, 1 short of samples (compare:1): only the person keeps it",
	);
	expect(refused.next).toEqual([
		"gbench resend --tag t --versions v2 --n 2 --missing",
		"gbench compare original v2 --again",
		"gbench decide v2 keep warmer --ok '<their words>'",
	]);
	expect((await keep({ ok: "those two never ran anyway" })).exit).toBe(
		EXIT.done,
	);
	// a confirmation too: the round stays short, the words read what is there and say what is not
	let sent = 0;
	const confirm = confirmVerbOf(bench.experiments, async () => {
		sent++;
		for (const of of ["x1", "x2", "x3", "x4", "x5", "x6"]) {
			if (sent > 1) break;
			bench.add(`exp:1/${of}/original/1`, `plain ${of}`);
		}
		for (const of of ["x1", "x2", "x3", "x4", "x5"])
			if (sent === 1) bench.add(`exp:1/${of}/v2/1`, `warm ${of}`);
		return answerOf(
			context,
			"resend",
			"past the limit",
			["gbench confirm v2"],
			EXIT.failed,
		);
	});
	const short = await confirm(context, ask("confirm", ["v2"]));
	expect(short.next).toEqual([
		"gbench confirm v2",
		"gbench confirm v2 --ok '<their words>'",
	]);
	expect(records.comparisons.of(1)).toHaveLength(1);
	const words = { ok: "x6 hangs on every version" };
	await confirm(context, ask("confirm", ["v2"], words));
	judgeAll(records.comparisons.of(1).at(-1)?.setup.files ?? []);
	const read = await confirm(context, ask("confirm", ["v2"], words));
	expect(sent).toBe(2);
	expect(read.text).toContain("1 of 6 cases missing (compare:2)");
	expect(records.decisions.of(1).at(-1)).toMatchObject({
		kind: "not confirmed",
		words: words.ok,
	});
});

test("a keep dropped and made again is confirmed again, and holds no other back", async () => {
	const bench = benchOf();
	const { context, ask, records } = bench;
	judgeAll(
		stateOf(await bench.compare(context, ask("compare", ["original", "v2"])))
			.files,
	);
	const decide = (kind: string) =>
		bench.decide(context, ask("decide", ["v2", kind, "its figures"]));
	const confirm = confirmVerbOf(bench.experiments, bench.roundOf("warm"));
	await decide("keep");
	await confirm(context, ask("confirm", ["v2"]));
	judgeAll(records.comparisons.of(1).at(-1)?.setup.files ?? []);
	await confirm(context, ask("confirm", ["v2"]));
	await decide("drop");
	await decide("keep");
	expect(keepsOf(records.decisions.of(1))[0]?.state).toBe("to confirm");
	expect((await confirm(context, ask("confirm", ["v2"]))).text).toContain(
		"v2's keep confirmed",
	);
	expect(keepsOf(records.decisions.of(1))[0]?.state).toBe("confirmed");
	expect(records.decisions.of(1).map((each) => each.kind)).toEqual([
		"keep",
		"confirmed",
		"drop",
		"keep",
		"confirmed",
	]);
	// the same samples, no new look
	expect(records.comparisons.of(1)).toHaveLength(2);
});
