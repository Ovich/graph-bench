// The experiment (node-replay §3, §4): the wizard's steps in order, the mandate's gate before any send, rounds (ids,
// --missing, the original's samples reused, --dry's price). Replay is a stand-in: nothing is served or sent.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type VerbRequest } from "@graph-bench/contracts";
import { budgetVerb } from "../cost";
import {
	type CaseRecord,
	type ExperimentRecord,
	Records,
	type VersionRecord,
} from "../records";
import {
	ReplayCrashed,
	ReplayFailed,
	type ReplayTarget,
	ReplayTooLong,
	replayVerb,
} from "../replay";
import { VersionRefused } from "../versions";
import { nextAfterPin } from "../versions/version-verb";
import { type RoundSender, roundVerb } from "./experiment-rounds";
import { stateOf } from "./experiment-state";
import { experimentVerbOf, showExperimentAnswer } from "./experiment-verb";
import { humanVerb } from "./human-verb";
import { Experiment } from "./index";

/** compare/'s check faults stood in for: the built-in `words` and nothing else. */
const experimentVerb = experimentVerbOf({
	faultOf: (_, check) =>
		check.startsWith("words ") ? undefined : `check ${check}: no such check`,
});

const RUBRIC = JSON.stringify({
	criteria: [
		{
			name: "no foreign facts",
			asks: "Does every fact come from the offer?",
			grader: "single",
			nodes: ["summarize"],
			scale: ["many", "several", "one", "none, vague", "none"],
			brief: "Read the offer first.",
			threshold: { min: 4, share: 0.9 },
			guardrail: true,
		},
		{
			name: "short",
			asks: "Is it short?",
			grader: "programmatic",
			check: "words 1-40",
		},
	],
});

/** `price`: what each replayed sample costs, and its estimate. */
function bench(price = 0.01, calls = 1) {
	const home = mkdtempSync(join(tmpdir(), "gbench-exp-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	for (const name of ["c1", "c2"])
		records.cases.add({
			name,
			tag: "qb",
			graph: "app",
			node: "summarize",
			namespace: "",
			sourceRun: "r1",
			taskId: `t-${name}`,
			step: 1,
			input: { msg: name },
			asNode: "gather",
			configurable: {},
			startedAt: "2026-12-18T10:00:00.000Z",
			calls,
			set: "tuning",
		} as Omit<CaseRecord, "added">);
	const version = (name: string, original: boolean, commit: string) => {
		// a version is offered only while its worktree is on disk (FIX5 NEW-6)
		mkdirSync(join(home, name), { recursive: true });
		records.versions.put({
			name,
			ref: name,
			commit,
			worktree: join(home, name),
			original,
			madeWorktree: original,
			changes: [],
		});
	};
	version("original", true, "a41c9e2");
	version("v2", false, "7d02b11");
	const context = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	};
	const sent: string[] = [];
	/** The code of each version's worktree, as a test edits it, and that of its samples. */
	const codes: Record<string, string> = { v4: "of v3", v3: "of v3" };
	const heldCodes: Record<string, string> = {};
	const sender: RoundSender = {
		holdCode: (name) => {
			const code = codes[name] ?? name;
			heldCodes[name] ??= code;
			if (heldCodes[name] !== code)
				throw new VersionRefused(`${name} holds other code`, [
					"gbench version add",
				]);
		},
		sameCodeAs: (name, names) =>
			names.find(
				(each) =>
					each !== name && (codes[each] ?? each) === (codes[name] ?? name),
			),
		check: async () => ({}) as ReplayTarget,
		estimate: () => price,
		replay: async (_target, found, id) => {
			sent.push(id);
			const version = id.split("/")[2] as string;
			return {
				id,
				caseName: found.name,
				version,
				commit: records.versions.get(version)?.commit ?? "",
				sources: found.input,
				nodes: [{ node: "summarize", output: {} }],
				calls: [
					{
						node: "summarize",
						usage: {},
						cost: price,
						cache: { read: 0, write: 0 },
					},
				],
				cost: price,
				cache: { read: 0, write: 0 },
				ms: 1,
			};
		},
	};
	const ask = (
		args: string[],
		flags: VerbRequest["flags"] = {},
		inputText?: string,
	) =>
		experimentVerb(context, {
			verb: "experiment",
			args,
			flags,
			folder,
			...(inputText ? { inputText } : {}),
		});
	const round = (flags: VerbRequest["flags"], isConfirm = false) =>
		roundVerb(
			context,
			{
				verb: "resend",
				args: [],
				flags: { tag: "qb", versions: "original,v2", ...flags },
				folder,
			},
			sender,
			isConfirm,
		);
	/** The project's spending cap, in the person's words (node-replay#D17). */
	const cap = (dollars: string) =>
		budgetVerb(context, {
			verb: "budget",
			args: [dollars],
			flags: { ok: "a cap for the test" },
			folder,
		});
	return {
		records,
		context,
		folder,
		sent,
		sender,
		ask,
		round,
		cap,
		version,
		codes,
	};
}

async function started(
	made: ReturnType<typeof bench>,
	budget = 5,
	cap: string | null = "100",
) {
	if (cap !== null) await made.cap(cap);
	await made.ask(["Fewer foreign facts?"], {
		cases: "qb",
		why: "brief.q1 shows offer facts",
	});
	await made.ask([], { ok: "fine, cases" });
	await made.ask([], { ok: "fine, versions" });
	await made.ask([], { rubric: "rubric.json" }, RUBRIC);
	await made.ask([], { ok: "fine, rubric" });
	await made.ask([], { budget: String(budget), why: "a few rounds" });
	await made.ask([], { ok: "fine, mandate" });
	return made.ask([], { ok: "fine, start" });
}

test("the wizard: one step at a time, each closed by the person's ok in their words, --step opening one again, start the yes", async () => {
	const made = bench();
	const draft = await made.ask(["Fewer foreign facts?"], {
		cases: "qb",
		why: "brief.q1",
	});
	expect(draft.text).toContain("exp:1 drafted");
	expect(draft.next).toEqual(["gbench experiment exp:1 --ok '<their words>'"]);
	const early = await made.ask([], { rubric: "r.json" }, RUBRIC);
	expect(early.exit).toBe(EXIT.refused);
	expect(early.text).toContain("one step at a time");
	expect(
		(await made.ask([], { ok: "fine, versions", step: "versions" })).text,
	).toContain("at step cases, not versions");
	await made.ask([], { ok: "fine, cases" });
	const versions = await made.ask([], { ok: "fine, versions" });
	expect(versions.exit).toBe(EXIT.done);
	expect(made.records.experiments.get(1)?.setup.versions).toEqual([
		"original",
		"v2",
	]);
	const bad = await made.ask(
		[],
		{ rubric: "r.json" },
		JSON.stringify({
			criteria: [{ name: "x", asks: "?", grader: "programmatic" }],
		}),
	);
	expect(bad.text).toContain("check: a programmatic criterion's");
	await made.ask([], { rubric: "r.json" }, RUBRIC);
	const rubric = made.records.experiments.get(1)?.setup.rubric;
	expect(rubric?.criteria[0]).toMatchObject({
		grader: "single",
		nodes: ["summarize"],
		guardrail: ["summarize"],
		threshold: { min: 4, share: 0.9 },
	});
	expect(rubric?.criteria[1]).toMatchObject({
		grader: "programmatic",
		nodes: "*",
		check: "words 1-40",
	});
	await made.ask([], { ok: "fine, rubric" });
	const back = await made.ask([], { step: "versions" });
	expect(back.text).toContain("step versions open again");
	expect(made.records.experiments.get(1)?.setup.oks).toMatchObject([
		{ step: "cases", words: "fine, cases" },
	]);
	// the cases set again with another why: the draft's own from then on
	await made.ask([], { step: "cases" });
	await made.ask([], { cases: "qb", why: "the fuller batch" });
	expect(made.records.experiments.get(1)?.why).toBe("the fuller batch");
	await made.ask([], { ok: "fine, cases" });
	expect((await made.ask([], { ok: "go", step: "start" })).exit).toBe(
		EXIT.refused,
	);
	const yes = await started(bench());
	expect(yes.text).toContain("started");
	expect(yes.data).toMatchObject({ experiment: { phase: "running" } });
});

test("the mandate's gate: a draft, a pause, a question to the person, over budget: refused before anything is checked or sent", async () => {
	const made = bench();
	await made.ask(["Fewer foreign facts?"], { cases: "qb", why: "w" });
	const draft = await made.round({ n: "1" });
	expect(draft.exit).toBe(EXIT.waitingOnHuman);
	expect(draft.text).toContain("no agreed mandate");
	await made.ask(["exp:1"], { end: true });
	const ran = bench();
	await started(ran, 0.05);
	await ran.ask([], { pause: true });
	expect((await ran.round({ n: "1" })).exit).toBe(EXIT.waitingOnHuman);
	await ran.ask([], { continue: true });
	await humanVerb(ran.context, {
		verb: "human",
		args: ["Is v2's tone right?"],
		flags: {},
		folder: ran.folder,
	});
	expect((await ran.round({ n: "1" })).text).toContain(
		"waits for the person's answer",
	);
	await humanVerb(ran.context, {
		verb: "human",
		args: [],
		flags: { answer: "yes" },
		folder: ran.folder,
	});
	// 2 cases x 2 versions x 2 = 8 samples at $0.01: $0.08 passes $0.05
	const over = await ran.round({ n: "2" });
	expect(over.exit).toBe(EXIT.refused);
	expect(over.text).toContain("over budget");
	expect(ran.sent).toEqual([]);
});

test("NEW-24: --dry on cases whose node made no model call warns: nothing to compare on cost", async () => {
	const made = bench(0, 0);
	await started(made);
	const dry = await made.round({ n: "1", dry: true });
	expect(dry.text).toContain(
		"warning: summarize made no model call in its recorded run: a sample costs nothing and compares nothing on cost",
	);
	expect(made.sent).toEqual([]);
});

test("rounds: exp ids, --dry priced, --missing tops up, the original's samples reused at its commit", async () => {
	const made = bench();
	await started(made);
	const dry = await made.round({ n: "2", dry: true });
	expect(dry.text).toBe(
		"8 samples · est. $0.080, $0.010 a sample · leaves $4.92 of $5.00 · nothing sent\nqb has 2 cases from 1 thread: a verdict needs 6, record 5 more threads",
	);
	expect(made.sent).toEqual([]);
	const first = await made.round({ n: "2" });
	expect(first.text).toBe("8 samples · 8 calls · $0.080");
	expect(made.sent).toContain("exp:1/c1/v2/2");
	expect(made.sent).toContain("exp:1/c2/original/1");
	const topped = await made.round({ n: "3", missing: true });
	expect(topped.text).toStartWith("4 samples");
	expect(
		made.records.experiments
			.held(1)
			.filter((each) => each.caseName === "c1" && each.version === "v2")
			.map((each) => each.k),
	).toEqual([1, 2, 3]);
	expect(
		(await made.round({ n: "3", missing: true, dry: true })).text,
	).toStartWith("0 samples");
	await made.ask([], { end: true });
	// exp:2 on the same cases: the original's 6 samples at a41c9e2 are reused, v2 replayed
	made.sent.length = 0;
	await started(made);
	const second = await made.round({ n: "3" });
	expect(second.text).toBe(
		"12 samples · 6 calls · $0.060 · 6 reused from exp:1",
	);
	expect(
		made.sent.every((id) => id.startsWith("exp:2/") && id.includes("/v2/")),
	).toBe(true);
	expect(
		made.records.experiments
			.held(2)
			.filter((each) => each.version === "original")
			.map((each) => each.sampleId),
	).toContain("exp:1/c1/original/1");
	await made.ask([], { end: true });
	// the original re-pinned at another commit: nothing reused
	made.records.versions.put({
		...(made.records.versions.get("original") as VersionRecord),
		commit: "b52e001",
	});
	await started(made);
	expect((await made.round({ n: "1", dry: true })).text).toStartWith(
		"4 samples · est.",
	);
});

test("SH-3 · --ok takes the person's words, a step's name alone refused; --step may name the open step", async () => {
	const made = bench();
	await made.ask(["Fewer foreign facts?"], { cases: "qb", why: "w" });
	const bare = await made.ask([], { ok: "cases" });
	expect(bare.exit).toBe(EXIT.refused);
	expect(bare.text).toContain("--ok takes the person's words");
	expect(bare.next).toEqual(["gbench experiment exp:1 --ok '<their words>'"]);
	const named = await made.ask([], { ok: "yes, these", step: "cases" });
	expect(named.text).toContain("cases ok: “yes, these”");
	const { steps } = (
		named.data as { experiment: { steps: { step: string; words?: string }[] } }
	).experiment;
	expect(steps.find((each) => each.step === "cases")?.words).toBe("yes, these");
});

test("SH-2 · every rubric fault at once, each naming its criterion and field", async () => {
	const made = bench();
	await made.ask(["Fewer foreign facts?"], { cases: "qb", why: "w" });
	await made.ask([], { ok: "fine" });
	await made.ask([], { ok: "fine" });
	const bad = await made.ask(
		[],
		{ rubric: "r.json" },
		JSON.stringify({
			criteria: [
				{ name: "tone", grader: "pairwise", nodes: "write" },
				{
					name: "long",
					asks: "Long?",
					grader: "programmatic",
					check: "pages 3",
				},
			],
			why: 3,
		}),
	);
	expect(bad.exit).toBe(EXIT.refused);
	expect(bad.text).toContain("4 faults");
	expect(bad.text).toContain("criterion tone: asks: the question, one line");
	expect(bad.text).toContain('criterion tone: nodes: ["<node>", …] or "*"');
	expect(bad.text).toContain("criterion long: check pages 3: no such check");
	expect(bad.text).toContain("why: one line");
});

test("SH-4 · --cases tag:<t> refused, the bare tag in next, every flag given kept (FIX5 NEW-8)", async () => {
	const made = bench();
	const prefixed = await made.ask(["q"], {
		cases: "tag:qb",
		why: "the words given",
	});
	expect(prefixed.exit).toBe(EXIT.refused);
	expect(prefixed.text).toContain(
		"tag:qb: --cases and --test take the bare tag, qb",
	);
	expect(prefixed.next).toEqual([
		"gbench experiment q --cases qb --why 'the words given'",
	]);
});

test("FIX8: --missing counts only the samples of a version's current commit: re-pointed, it tops up on the new code", async () => {
	const made = bench();
	await started(made);
	await made.round({ n: "2" });
	const v2 = made.records.versions.get("v2") as VersionRecord;
	made.records.versions.put({ ...v2, commit: "6f20621" });
	made.sent.length = 0;
	const topped = await made.round({ n: "2", missing: true });
	expect(topped.text).toStartWith("4 samples");
	expect(made.sent.every((id) => id.includes("/v2/"))).toBe(true);
	expect(made.sent).toContain("exp:1/c1/v2/3");
	expect(made.sent).toContain("exp:1/c1/v2/4");
});

test("SH-5 · --budget 0 is a $0 experiment: running, a paid round refused as over budget", async () => {
	const made = bench();
	const yes = await started(made, 0);
	expect(yes.data).toMatchObject({ experiment: { phase: "running" } });
	const paid = await made.round({ n: "1" });
	expect(paid.exit).toBe(EXIT.refused);
	expect(paid.text).toContain("over budget");
	expect(made.sent).toEqual([]);
});

test("the project's cap (node-replay#D17): none set refuses a round with next; $0 refuses it; the experiment's budget and the cap both hold; the round's spend counts on the cap", async () => {
	const none = bench();
	await started(none, 5, null);
	const refusedNone = await none.round({ n: "1" });
	expect(refusedNone.exit).toBe(EXIT.refused);
	expect(refusedNone.text).toStartWith("no spending cap set: a round of exp:1");
	expect(refusedNone.next).toEqual([
		"gbench budget <dollars> --ok '<their words>'",
	]);
	expect(none.sent).toEqual([]);
	const zero = bench();
	await started(zero, 5, "0");
	const refusedZero = await zero.round({ n: "1" });
	expect(refusedZero.text).toContain("over the project's cap");
	expect(zero.sent).toEqual([]);
	// 4 samples at $0.01: within a $5 budget, over a $0.03 cap
	const both = bench();
	await started(both, 5, "0.03");
	const overCap = await both.round({ n: "1" });
	expect(overCap.exit).toBe(EXIT.refused);
	expect(overCap.text).toContain("passes the $0.030 cap; nothing sent");
	expect(overCap.next).toEqual(["gbench budget 0.04 --ok '<their words>'"]);
	expect(both.sent).toEqual([]);
	// within the cap, over the experiment's own $0.02 budget: the budget refuses
	const budget = bench();
	await started(budget, 0.02, "10");
	expect((await budget.round({ n: "1" })).text).toContain("over budget");
	await budget.cap("10");
	const fits = bench();
	await started(fits, 5, "0.05");
	expect((await fits.round({ n: "1" })).exit).toBe(EXIT.done);
	const shown = await fits.cap("0.05");
	expect(shown.data).toMatchObject({
		spent: { experiments: 0.04, scratch: 0, labs: 0, recordings: 0 },
	});
	expect(shown.text).toContain("cap $0.050 · spent $0.040 · left");
	// $0.01 left: the next round of 4 samples is refused before anything is sent
	fits.sent.length = 0;
	expect((await fits.round({ n: "2", missing: true })).text).toContain(
		"over the project's cap",
	);
	expect(fits.sent).toEqual([]);
});

test("shakedown 2 NEW-1: a $0 budget and a $0 cap send $0 samples; a priced one is refused", async () => {
	const free = bench(0);
	await started(free, 0, "0");
	const sent = await free.round({ n: "1" });
	expect(sent.exit).toBe(EXIT.done);
	expect(free.sent).toHaveLength(4);
	const unset = bench(0);
	await started(unset, 0, null);
	expect((await unset.round({ n: "1" })).exit).toBe(EXIT.done);
	const paid = bench(0.01);
	await started(paid, 0, "0");
	expect((await paid.round({ n: "1" })).text).toContain("over budget");
	const capped = bench(0.01);
	await started(capped, 5, "0");
	expect((await capped.round({ n: "1" })).text).toContain(
		"over the project's cap",
	);
	expect([...paid.sent, ...capped.sent]).toEqual([]);
});

test("NEW-2 · a criterion's or guardrail's node not in the cases' graph is a fault, all at once, the graph's nodes named", async () => {
	const made = bench();
	await made.ask(["Fewer foreign facts?"], { cases: "qb", why: "w" });
	await made.ask([], { ok: "fine" });
	await made.ask([], { ok: "fine" });
	const bad = await made.ask(
		[],
		{ rubric: "r.json" },
		JSON.stringify({
			criteria: [
				{ name: "tone", asks: "Warm?", nodes: ["nope"] },
				{ name: "kept", asks: "Kept?", nodes: ["summarize", "gone"] },
				{ name: "all", asks: "All?", nodes: "*" },
			],
		}),
	);
	expect(bad.exit).toBe(EXIT.refused);
	expect(bad.text).toContain("2 faults");
	expect(bad.text).toContain(
		"criterion tone: nodes: nope not in app (as recorded in the cases' runs); its nodes: summarize",
	);
	expect(bad.text).toContain("criterion kept: nodes: gone not in app");
	const good = await made.ask([], { rubric: "r.json" }, RUBRIC);
	expect(good.text).toContain("rubric set");
});

test("NEW-3a · --ok '' is refused in one line with next, the step left open", async () => {
	const made = bench();
	await made.ask(["Fewer foreign facts?"], { cases: "qb", why: "w" });
	const empty = await made.ask([], { ok: "" });
	expect(empty.exit).toBe(EXIT.refused);
	expect(empty.text).toContain("--ok takes the person's words");
	expect(empty.next).toEqual(["gbench experiment exp:1 --ok '<their words>'"]);
	const shown = await made.ask([]);
	expect(shown.text).toContain("1 cases    open, set");
});

test("NEW-3b · the versions there are by default; the original named alone is taken", async () => {
	const made = bench();
	expect(nextAfterPin(made.records)).toEqual(["gbench version list"]);
	await made.ask(["Fewer foreign facts?"], { cases: "qb", why: "w" });
	await made.ask([], { ok: "fine" });
	// the versions there are are included unless others are named; the original alone is enough
	expect((await made.ask([])).text).toContain("v2 7d02b11");
	const alone = await made.ask([], { versions: "original" });
	expect(alone.exit).toBe(EXIT.done);
	expect(alone.next).toEqual(["gbench experiment --rubric <file|->"]);
	// opened again, it stays open until it is set
	await made.ask([], { step: "versions" });
	const both = await made.ask([], { versions: "original,v2" });
	expect(both.text).toContain("2 versions open, set");
});

test("FIX6 S-3: the draft, as shown and at its rubric step, names the readers and checks folders", async () => {
	const made = bench();
	await made.ask(["Fewer foreign facts?"], { cases: "qb", why: "brief.q1" });
	await made.ask([], { ok: "fine, cases" });
	await made.ask([], { ok: "fine, versions" });
	const recordsFolder = made.records.project.recordsFolder;
	const folders = [
		`readers: ${join(recordsFolder, "readers")}`,
		`checks: ${join(recordsFolder, "checks")}`,
	];
	const rubricStep = await made.ask([], { rubric: "r.json" }, RUBRIC);
	const shown = showExperimentAnswer(made.context, "@draft", false);
	for (const line of folders) {
		expect(rubricStep.text).toContain(line);
		expect(shown.text).toContain(line);
	}
});

test("test cases are confirm's alone: a round or a scratch replay on them is refused before anything, whoever's they are", async () => {
	const made = bench();
	const { records } = made;
	for (const each of records.cases.list("qb").slice(0, 1))
		records.cases.add({ ...each, name: "x1", tag: "held", taskId: "t-x1" });
	await made.cap("100");
	await made.ask(["Fewer?"], { cases: "qb", test: "held", why: "q1" });
	await made.ask([], { ok: "fine, cases" });
	await made.ask([], { ok: "fine, versions" });
	await made.ask([], { rubric: "rubric.json" }, RUBRIC);
	await made.ask([], { ok: "fine, rubric" });
	await made.ask([], { budget: "0.02", why: "one" });
	await made.ask([], { ok: "fine, mandate" });
	await made.ask([], { ok: "fine, start" });
	const replay = (name: string) =>
		replayVerb(made.context, {
			verb: "replay",
			args: [name],
			flags: { version: "v2", dry: true },
			folder: made.folder,
		});
	for (const dry of [true, false]) {
		const refused = await made.round({ tag: "held", dry });
		expect(refused.exit).toBe(EXIT.refused);
		expect(refused.text).toContain("held: exp:1's test cases");
		expect(refused.next).toEqual([
			"gbench resend --tag qb --versions original,v2 --n 3 --dry",
		]);
	}
	records.decisions.add(1, { version: "v2", kind: "keep", reason: "r" });
	expect((await made.round({ tag: "held" })).next).toEqual([
		"gbench confirm v2 --dry",
	]);
	const scratch = await replay("x1");
	expect(scratch.exit).toBe(EXIT.refused);
	expect(scratch.text).toContain("x1 is a test case of exp:1");
	expect(scratch.next).toEqual(["gbench replay c1 --version v2 --dry"]);
	expect(made.sent).toEqual([]);
	// confirm's own round goes there, and its lines are confirm's
	const dear = await made.round({ tag: "held", n: "3" }, true);
	expect(dear.next.join("\n")).not.toContain("resend");
	expect(dear.next[0]).toStartWith("gbench confirm v2 --n 2");
	expect((await made.round({ tag: "held", n: "1" }, true)).exit).toBe(0);
	expect(made.sent).toEqual(["exp:1/x1/original/1", "exp:1/x1/v2/1"]);
	// ended, they stay held back, until a newer experiment tunes on them
	records.experiments.state(1, "ended");
	expect((await replay("x1")).text).toContain("a test case of exp:1");
	await made.ask(["On the old ones?"], { cases: "held", why: "used up" });
	expect((await replay("x1")).text).not.toContain("a test case");
	expect((await replay("c1")).text).not.toContain("a test case");
});

test("three scratch samples of a case and version are the most: --dry refuses the fourth as the replay itself does", async () => {
	const made = bench();
	const { records, sender } = made;
	const found = records.cases.get("c1") as CaseRecord;
	for (const k of [1, 2, 3])
		records.samples.add(
			await sender.replay({} as ReplayTarget, found, `scratch/c1/v2/${k}`),
		);
	const asked = (flags: VerbRequest["flags"]) =>
		replayVerb(made.context, {
			verb: "replay",
			args: ["c1"],
			flags: { version: "v2", ...flags },
			folder: made.folder,
		});
	const dry = await asked({ dry: true });
	expect(dry.exit).toBe(EXIT.refused);
	expect(dry).toEqual(await asked({}));
});

test("a draft leaves out the versions dropped before, and says so; one named is taken", async () => {
	const made = bench();
	await started(made);
	const { records } = made;
	made.version("v3", false, "3333333");
	records.decisions.add(1, { version: "v2", kind: "keep", reason: "r" });
	records.decisions.add(1, { version: "v2", kind: "drop", reason: "cold" });
	await made.ask(["exp:1"], { end: true });
	const draft = await made.ask(["And now?"], { cases: "qb", why: "w" });
	expect(draft.text).toContain(
		"versions: original a41c9e2 (pinned original), v3 3333333 · left out, dropped before: v2",
	);
	await made.ask([], { ok: "fine, cases" });
	const named = await made.ask([], { versions: "original,v2" });
	expect(named.text).toContain(
		"versions: original a41c9e2 (pinned original), v2 7d02b11\n",
	);
});

test("a version joins the running experiment with its first round: said by --dry, held by the gates, refused as another's twin", async () => {
	const made = bench();
	await started(made, 0.2);
	const held = () => made.records.experiments.get(1)?.setup.versions;
	expect((await made.round({ n: "1" })).exit).toBe(EXIT.done);
	made.version("v3", false, "3333333");
	made.version("v4", false, "4444444");
	const dry = await made.round({ versions: "v3", n: "2", dry: true });
	expect(dry.text).toContain("v3 joins exp:1");
	expect(held()).toEqual(["original", "v2"]);
	const dear = await made.round({ versions: "v3", n: "20" });
	expect(dear.text).toContain("over budget");
	expect(held()).toEqual(["original", "v2"]);
	const joined = await made.round({ versions: "v3", n: "2" });
	expect(joined.text).toContain("v3 joined exp:1");
	expect(held()).toEqual(["original", "v2", "v3"]);
	expect(joined.next).toEqual([
		"gbench compare original original",
		"gbench compare original v3",
	]);
	const twin = await made.round({ versions: "original,v4" });
	expect(twin.exit).toBe(EXIT.refused);
	expect(twin.text).toContain("v4 is the same code as v3");
	const unknown = await made.round({ versions: "v9" });
	expect(unknown.text).toContain("no version v9");
	expect(held()).toEqual(["original", "v2", "v3"]);
	const fixed = await made.ask([], { versions: "original,v3" });
	expect(fixed.text).toContain("a version joins with its first round");
	await made.ask([], { pause: true });
	expect((await made.round({ versions: "v3" })).text).toContain("is paused");
	await made.ask([], { end: true });
	expect((await made.round({ versions: "v3" })).exit).not.toBe(EXIT.done);
});

test("samples of two codes are never one version's: edited after them it is refused, edited while replayed they are left out", async () => {
	const made = bench();
	await started(made);
	expect((await made.round({ n: "1" })).exit).toBe(EXIT.done);
	made.codes.v2 = "edited";
	const before = made.sent.length;
	const refused = await made.round({ n: "1" });
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain("v2 holds other code");
	expect(made.sent.length).toBe(before);
	made.version("v3", false, "3333333");
	const { push } = made.sent;
	made.sent.push = (...ids) => {
		made.codes.v3 = "edited while replayed";
		return push.apply(made.sent, ids);
	};
	const during = await made.round({ versions: "v3", n: "1" });
	expect(during.exit).toBe(EXIT.failed);
	expect(during.text).toContain(
		"v3 was edited while it was replayed: its 2 samples left out",
	);
	expect(
		made.records.samples.headsOf("c1", "v3").map((each) => each.commit),
	).toEqual(["edited"]);
	// still paid for
	expect(showExperimentAnswer(made.context, "@exp", false).text).toContain(
		"$0.06",
	);
});

test("the original alone starts an experiment, no one asked to choose versions; its next line makes one", async () => {
	const made = bench();
	made.records.versions.remove("v2");
	await made.cap("100");
	await made.ask(["Fewer?"], { cases: "qb", why: "q1" });
	const cases = await made.ask([], { ok: "fine, cases" });
	expect(cases.text).toContain("versions: original a41c9e2 (pinned original)");
	expect(cases.text).toContain("$0.00 a version, 3 samples a case");
	expect(cases.next).toEqual(["gbench experiment --rubric <file|->"]);
	await made.ask([], { rubric: "rubric.json" }, RUBRIC);
	await made.ask([], { ok: "fine, rubric" });
	await made.ask([], { budget: "1", why: "a few" });
	await made.ask([], { ok: "fine, mandate" });
	const begun = await made.ask([], { ok: "fine, start" });
	expect(begun.next[0]).toBe(
		"gbench resend --tag qb --versions original --n 3 --dry",
	);
	const round = await made.round({ versions: "original", n: "1" });
	expect(round.next).toEqual(["gbench compare original original"]);
	expect((await made.ask([])).next).toEqual([
		"gbench version add v2 --worktree <path> --why '<what it changes>'",
		"gbench resend --tag qb --versions v2 --n 3 --dry",
	]);
});

test("confirmed with no test cases: the round sends only what no comparison has read, the original's too, and once", async () => {
	const made = bench();
	await started(made);
	await made.round({ n: "1" });
	made.records.comparisons.add(1, () => ({
		experiment: 1,
		a: "original",
		b: "v2",
		selfCheck: false,
		criteria: [],
		folder: "x",
		pairs: ["c1", "c2"].map((of, at) => ({
			id: `p${at}`,
			case: of,
			a: `exp:1/${of}/original/1`,
			b: `exp:1/${of}/v2/1`,
		})),
		files: [],
		leftOut: [],
		checksFailed: [],
	}));
	const before = made.sent.length;
	const confirming = () => made.round({ n: "2", missing: true }, true);
	expect((await confirming()).exit).toBe(EXIT.done);
	expect(made.sent.slice(before).sort()).toEqual(
		["c1", "c2"].flatMap((of) =>
			["original", "v2"].flatMap((version) =>
				[2, 3].map((k) => `exp:1/${of}/${version}/${k}`),
			),
		),
	);
	const sent = made.sent.length;
	await confirming();
	expect(made.sent.length).toBe(sent);
});

test("the rubric changes while it runs: proposed with why, in force on the person's words, refused in theirs, none overwritten", async () => {
	const made = bench();
	await started(made);
	const setup = () => made.records.experiments.get(1)?.setup;
	const first = setup()?.rubric;
	const worded = (asks: string) =>
		JSON.stringify({
			criteria: JSON.parse(RUBRIC).criteria.map((each: { name: string }) =>
				each.name === "no foreign facts" ? { ...each, asks } : each,
			),
		});
	const given = (asks: string, flags: VerbRequest["flags"]) =>
		made.ask([], { rubric: "r.json", ...flags }, worded(asks));
	expect((await given("Any other fact?", {})).text).toContain("--why '<why>'");
	const proposed = await given("Any other fact?", { why: "the judges split" });
	expect(proposed.text).toContain(
		"rubric 2 proposed, waits for the person: reworded no foreign facts",
	);
	expect(proposed.next).toEqual([
		"gbench experiment exp:1 --ok '<their words>'",
		"gbench experiment --rubric keep --ok '<their words>'",
	]);
	expect(setup()?.rubric).toEqual(first as never);
	// a proposal stops nothing
	expect((await made.round({ n: "1" })).exit).toBe(EXIT.done);
	const kept = await made.ask([], { rubric: "keep", ok: "no, it is fine" });
	expect(kept.text).toContain("“no, it is fine”");
	expect(setup()).toMatchObject({ rubric: first });
	expect(setup()?.proposal).toBeUndefined();
	expect((await made.ask([], { ok: "yes" })).exit).toBe(EXIT.refused);
	await given("Any other fact?", { why: "the judges split" });
	const agreed = await made.ask([], { ok: "yes, clearer" });
	expect(agreed.text).toContain(
		"rubric 2 in force from the next comparison on: “yes, clearer”",
	);
	await given("No fact but the offer's?", {
		why: "they asked",
		ok: "say offer",
	});
	const same = await given("No fact but the offer's?", { why: "again" });
	expect(same.text).toContain("nothing changes");
	const history = showExperimentAnswer(made.context, "@exp", "rubrics").text;
	for (const line of [
		/^rubric 1 · .* · the person\n {2}“fine, rubric”$/m,
		/^rubric 2 · .* · the agent, agreed by the person\n {2}“yes, clearer”\n {2}why: the judges split\n {2}changes: reworded no foreign facts$/m,
		/^rubric 3 · .* · the person\n {2}“say offer”$/m,
	])
		expect(history).toMatch(line);
	expect(history).toContain("Does every fact come from the offer?");
	expect(history).toContain("Any other fact?");
	// the one turned down, under the rubric that stayed: what it proposed, why, their no and when
	expect(history).toMatch(
		/\nturned down · \S+ \S+ · proposed by the agent \S+ \S+\n {2}“no, it is fine”\n {2}why: the judges split\n {2}reworded no foreign facts: .*Does every fact come from the offer\?.* → .*Any other fact\?.*\nrubric 2 /,
	);
	expect(history.match(/turned down/g)).toHaveLength(1);
});

test("each step's ok stands beside what it was said of: a rubric and a budget changed since with their own words, what joined after told apart", async () => {
	const made = bench();
	await started(made);
	const { records } = made;
	const step = (name: string) =>
		stateOf(records, records.experiments.get(1) as ExperimentRecord).steps.find(
			(each) => each.step === name,
		);
	expect(step("rubric")?.words).toBe("fine, rubric");
	expect(step("mandate")?.words).toBe("fine, mandate");
	expect(step("versions")?.since).toBeUndefined();
	await made.ask(
		[],
		{ rubric: "r.json", why: "w", ok: "yes, clearer" },
		RUBRIC.replace("from the offer", "from the offer alone"),
	);
	await made.ask([], { budget: "9", why: "take more" });
	expect(step("rubric")?.words).toBe("yes, clearer");
	expect(step("mandate")?.words).toBe("take more");
	made.version("v3", false, "3333333");
	await made.round({ versions: "v3", n: "1" });
	expect(step("versions")).toMatchObject({
		words: "fine, versions",
		since: "1 version",
	});
	records.cases.add({
		...(records.cases.get("c1") as CaseRecord),
		name: "late",
		taskId: "t-late",
	});
	expect(step("cases")).toMatchObject({
		words: "fine, cases",
		since: "1 case",
	});
});

test("after a rubric change the versions still in play are to judge again, and the self-check only where a judge's words changed", async () => {
	const made = bench();
	await started(made);
	const { records } = made;
	const compared = (b: string, rubric: number) =>
		records.comparisons.add(1, () => ({
			experiment: 1,
			a: "original",
			b,
			selfCheck: b === "original",
			criteria: records.experiments.get(1)?.setup.rubric?.criteria ?? [],
			folder: "x",
			pairs: [],
			files: [],
			leftOut: [],
			checksFailed: [],
			rubric,
		}));
	const changed = (
		change: (criteria: { name: string; asks?: string }[]) => object[],
	) =>
		made.ask(
			[],
			{ rubric: "r.json", why: "w", ok: "yes" },
			JSON.stringify({ criteria: change(JSON.parse(RUBRIC).criteria) }),
		);
	await made.round({ n: "1" });
	made.version("v3", false, "3333333");
	await made.round({ versions: "v3", n: "1" });
	for (const name of ["original", "v2", "v3"]) compared(name, 1);
	records.decisions.add(1, { version: "v3", kind: "drop", reason: "r" });
	const dropped = await changed(([facts]) => [facts as object]);
	expect(dropped.next).toEqual(["gbench compare original v2 --again"]);
	const reworded = await changed(([facts]) => [
		{ ...facts, asks: "Only facts?" },
	]);
	expect(reworded.next).toEqual([
		"gbench compare original original --again",
		"gbench compare original v2 --again",
	]);
	compared("original", 3);
	compared("v2", 3);
	expect((await made.ask([])).next[0]).toContain("gbench resend");
});

test("a replay the version's own run fails is a sample, kept with its error and not asked again; another failure is neither", async () => {
	const made = bench();
	await started(made);
	const { replay } = made.sender;
	let broken = true;
	made.sender.replay = async (target, found, id) => {
		const sample = await replay(target, found, id);
		if (id.endsWith("/c1/v2/1"))
			throw new ReplayCrashed(`${id} failed on v2: TypeError: no draft`, [], {
				...sample,
				nodes: [],
				failed: "TypeError: no draft",
			});
		if (id.endsWith("/c2/v2/1") && broken)
			throw new ReplayFailed(`${id} failed: the API answered 529`, []);
		return sample;
	};
	const round = await made.round({ versions: "v2", n: "1" });
	expect(round.exit).toBe(EXIT.failed);
	expect(round.text).toContain(
		"failed on v2, and counts: exp:1/c1/v2/1: TypeError: no draft",
	);
	expect(round.text).toContain(
		"failed, not counted: exp:1/c2/v2/1 failed: the API answered 529",
	);
	expect(made.records.samples.get("exp:1/c1/v2/1")?.failed).toBe(
		"TypeError: no draft",
	);
	expect(made.records.samples.get("exp:1/c2/v2/1")).toBeUndefined();
	// one past the time limit is counted by its version, for the comparison to say
	made.sender.replay = async (target, found, id) => {
		if (id.endsWith("/c2/v2/1"))
			throw new ReplayTooLong(`${id} ran past 300 s on v2`, []);
		return replay(target, found, id);
	};
	await made.round({ versions: "v2", n: "1", missing: true });
	expect(made.records.experiments.get(1)?.setup.tooLong).toEqual({
		"qb/v2": 1,
	});
	made.sender.replay = replay;
	broken = false;
	const before = made.sent.length;
	const again = await made.round({ versions: "v2", n: "1", missing: true });
	expect(again.exit).toBe(EXIT.done);
	expect(made.sent.slice(before)).toEqual(["exp:1/c2/v2/1"]);
	// what the rounds asked for is kept: a shortage shows though every case has the same
	const asked = () => made.records.experiments.get(1)?.setup.asked;
	expect(asked()).toEqual({ "qb/v2": 1 });
	await made.round({ versions: "original,v2", n: "2" });
	expect(asked()).toEqual({ "qb/original": 2, "qb/v2": 3 });
	await made.round({ versions: "v2", n: "3", missing: true });
	expect(asked()).toEqual({ "qb/original": 2, "qb/v2": 3 });
});

test("the cases step says what its cases cannot do: too few threads, several cases of one, one in both tags; a round too small says so before it is sent", async () => {
	const made = bench();
	const { records } = made;
	const add = (tag: string, name: string, sourceRun: string) =>
		records.cases.add({
			...(records.cases.get("c1") as CaseRecord),
			name,
			tag,
			sourceRun,
			taskId: `t-${name}`,
			input: { msg: name },
		});
	for (const at of [2, 3, 4, 5, 6, 7]) add("qb", `q${at}`, `r${at}`);
	for (const at of [7, 8, 9, 10]) add("held", `h${at}`, `r${at}`);
	const draft = await made.ask(["Fewer foreign facts?"], {
		cases: "qb",
		test: "held",
		why: "w",
	});
	expect(draft.text).toContain(
		"cases: qb (8 cases from 7 threads) · test held (4 cases), kept apart · a verdict needs cases from 6 threads, on the test cases 6 and one more at each later look",
	);
	expect(draft.text).toContain(
		"⚠ qb: 8 cases from 7 threads: cases of one thread, or of one input, count as one",
	);
	expect(draft.text).toContain(
		"⚠ held: 4 cases: a verdict needs 6, record 2 more threads; until then no keep can be confirmed",
	);
	expect(draft.text).toContain(
		"⚠ 1 thread gives cases to both tags: what is tuned on is no test",
	);
	const few = bench();
	expect((await started(few)).text).not.toContain("⚠");
	expect((await few.round({ n: "1", dry: true })).text).toContain(
		"qb has 2 cases from 1 thread: a verdict needs 6, record 5 more threads",
	);
});

test("failures are set aside in the person's words alone: sent again, the old ones kept with the words; the original's are never reused", async () => {
	const made = bench();
	await started(made);
	const { replay } = made.sender;
	let isDown = true;
	made.sender.replay = async (target, found, id) => {
		const sample = await replay(target, found, id);
		if (isDown)
			throw new ReplayCrashed(`${id} failed: boom`, [], {
				...sample,
				nodes: [],
				failed: "boom",
			});
		return sample;
	};
	await made.round({ versions: "original,v2", n: "1" });
	isDown = false;
	// without the words they stay, counted
	const before = made.sent.length;
	await made.round({ versions: "v2", n: "1", missing: true });
	expect(made.sent.length).toBe(before);
	const words = {
		ok: "our search was down that hour",
		missing: true,
		versions: "v2",
		n: "1",
	};
	expect((await made.round({ ...words, dry: true })).text).toContain(
		"2 samples",
	);
	expect(made.records.samples.get("exp:1/c1/v2/1")).not.toHaveProperty("aside");
	const again = await made.round(words);
	expect(again.text).toContain(
		"2 failed samples set aside in the person's words, kept and not counted: “our search was down that hour”",
	);
	expect(made.sent.slice(before)).toEqual(["exp:1/c1/v2/2", "exp:1/c2/v2/2"]);
	expect(made.records.samples.get("exp:1/c1/v2/1")).toMatchObject({
		failed: "boom",
		aside: "our search was down that hour",
	});
	expect(
		Experiment.samplesOf(made.records, 1, "v2").map(({ id }) => id),
	).toEqual(["exp:1/c1/v2/2", "exp:1/c2/v2/2"]);
	expect(made.sent.length).toBe(before + 2);
	await made.round(words);
	expect(made.sent.length).toBe(before + 2);
	// the next experiment sends the original anew rather than take its outage over
	await made.ask([], { end: true });
	await started(made, 5, null);
	const next = await made.round({ versions: "original", n: "1" });
	expect(next.text).not.toContain("reused");
	expect(made.sent.at(-1)).toBe("exp:2/c2/original/1");
});
