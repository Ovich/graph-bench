// The experiment (node-replay §3, §4): the wizard's steps in order, the mandate's gate before any send, rounds (ids,
// --missing, the original's samples reused, --dry's price). Replay is a stand-in: nothing is served or sent.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type VerbRequest } from "@graph-bench/contracts";
import { type CaseRecord, Records, type VersionRecord } from "../records";
import type { ReplayTarget } from "../replay";
import { type RoundSender, roundVerb } from "./experiment-rounds";
import { experimentVerb } from "./experiment-verb";
import { humanVerb } from "./human-verb";

const RUBRIC = JSON.stringify({
	criteria: [
		{
			name: "no foreign facts",
			asks: "Does every fact come from the offer?",
			grader: "single",
			nodes: ["question_bank"],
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

function bench() {
	const home = mkdtempSync(join(tmpdir(), "gbench-exp-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	for (const name of ["c1", "c2"])
		records.cases.add({
			name,
			tag: "qb",
			graph: "app",
			node: "question_bank",
			namespace: "",
			sourceRun: "r1",
			taskId: `t-${name}`,
			step: 1,
			input: { msg: name },
			asNode: "gather",
			configurable: {},
			startedAt: "2026-12-18T10:00:00.000Z",
			calls: 1,
			set: "tuning",
		} as Omit<CaseRecord, "added">);
	const version = (name: string, original: boolean, commit: string) =>
		records.versions.put({
			name,
			ref: name,
			commit,
			worktree: join(home, name),
			original,
			madeWorktree: original,
			changes: [],
		});
	version("original", true, "a41c9e2");
	version("v2", false, "7d02b11");
	const context = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	};
	const sent: string[] = [];
	const sender: RoundSender = {
		check: async () => ({}) as ReplayTarget,
		estimate: () => 0.01,
		replay: async (_target, found, id) => {
			sent.push(id);
			const version = id.split("/")[2] as string;
			return {
				id,
				caseName: found.name,
				version,
				commit: records.versions.get(version)?.commit ?? "",
				sources: found.input,
				nodes: [{ node: "question_bank", output: {} }],
				calls: [
					{
						node: "question_bank",
						usage: {},
						cost: 0.01,
						cache: { read: 0, write: 0 },
					},
				],
				cost: 0.01,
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
	const round = (flags: VerbRequest["flags"]) =>
		roundVerb(
			context,
			{
				verb: "resend",
				args: [],
				flags: { tag: "qb", versions: "original,v2", ...flags },
				folder,
			},
			sender,
		);
	return { records, context, folder, sent, ask, round };
}

async function started(made: ReturnType<typeof bench>, budget = 5) {
	await made.ask(["Fewer foreign facts?"], {
		cases: "qb",
		why: "brief.q1 shows offer facts",
	});
	await made.ask([], { ok: "cases" });
	await made.ask([], { ok: "versions" });
	await made.ask([], { rubric: "rubric.json" }, RUBRIC);
	await made.ask([], { ok: "rubric" });
	await made.ask([], { budget: String(budget), why: "a few rounds" });
	await made.ask([], { ok: "mandate" });
	return made.ask([], { ok: "start" });
}

test("the wizard: one step at a time, each closed by --ok, --step opening one again, start the yes", async () => {
	const made = bench();
	const draft = await made.ask(["Fewer foreign facts?"], {
		cases: "qb",
		why: "brief.q1",
	});
	expect(draft.text).toContain("exp:1 drafted");
	expect(draft.next).toEqual(["gbench experiment exp:1 --ok cases"]);
	const early = await made.ask([], { rubric: "r.json" }, RUBRIC);
	expect(early.exit).toBe(EXIT.refused);
	expect(early.text).toContain("one step at a time");
	expect((await made.ask([], { ok: "versions" })).text).toContain(
		"at step cases",
	);
	await made.ask([], { ok: "cases" });
	const versions = await made.ask([], { ok: "versions" });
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
		nodes: ["question_bank"],
		guardrail: ["question_bank"],
		threshold: { min: 4, share: 0.9 },
	});
	expect(rubric?.criteria[1]).toMatchObject({
		grader: "programmatic",
		nodes: "*",
		check: "words 1-40",
	});
	await made.ask([], { ok: "rubric" });
	const back = await made.ask([], { step: "versions" });
	expect(back.text).toContain("step versions open again");
	expect(
		made.records.experiments.get(1)?.setup.oks.map((each) => each.step),
	).toEqual(["cases"]);
	expect((await made.ask([], { ok: "start" })).exit).toBe(EXIT.refused);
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

test("rounds: exp ids, --dry priced, --missing tops up, the original's samples reused at its commit", async () => {
	const made = bench();
	await started(made);
	const dry = await made.round({ n: "2", dry: true });
	expect(dry.text).toBe(
		"8 samples · est. $0.010/sample · $0.080 of $5.00 · nothing sent",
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
