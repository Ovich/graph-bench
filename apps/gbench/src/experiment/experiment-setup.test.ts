// Starting an experiment: a draft created by its question and cases (by tag), set one step at a time (cases, rubric,
// mandate, start), each closed by the person's ok; the ok on start is the yes; the baseline the cases' current requests,
// versions gated by the self-check.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, VERB_NAMES, type VerbRequest } from "@graph-bench/contracts";
import { parseCommand } from "../lib/verb-table";
import { Records } from "../records";
import { asRecordedCall } from "../records/recorded-fixture";
import { Experiment, experimentVerb } from ".";

const clock = () => new Date("2026-12-16T10:00:00Z");
const QUESTION = "Shorter, every fact kept?";
const RUBRIC = JSON.stringify({
	judged: [{ name: "facts", asks: "Is every fact there?" }],
	checks: [{ name: "length", passes_when: "under 120 words" }],
});

function project() {
	const home = mkdtempSync(join(tmpdir(), "gbench-setup-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "w",
		source: { from: "new" },
		folder: join(folder, "w"),
	});
	records.labs.create({
		name: "h",
		source: { from: "new" },
		folder: join(folder, "h"),
	});
	records.labs.addTags("w", ["dev"]);
	records.labs.addTags("h", ["held"]);
	asRecordedCall(home, folder, "w");
	asRecordedCall(home, folder, "h");
	for (const name of ["w", "w-2"])
		records.variants.add({ name, lab: "w", snapshot: "s", changes: [] });
	const verb = (
		args: string[],
		flags: Record<string, string | boolean> = {},
		inputText?: string,
	) =>
		experimentVerb(context, {
			verb: "experiment",
			args,
			flags,
			folder: ".",
			...(inputText ? { inputText } : {}),
		} as VerbRequest);
	return { home, folder, records, context, verb };
}

const CASES = { cases: "tag:dev", test: "tag:held", why: "two people" };

const MANDATE = JSON.stringify({
	budget: 0.5,
	involve: "at-end",
	why: "a pilot, they read the end",
});
const OK_LINE = "gbench experiment --ok '<their words>'";

/** Steps 1 to 3 set and closed by the person's oks: the start open, its ok the yes. */
async function filled(bench: ReturnType<typeof project>) {
	await bench.verb([QUESTION], CASES);
	await bench.verb([], { ok: "these cases" });
	await bench.verb([], { rubric: RUBRIC, why: "facts first" }, RUBRIC);
	await bench.verb([], { ok: "that rubric" });
	await bench.verb([], { mandate: true }, MANDATE);
	return bench.verb([], { ok: "fine" });
}

test("a draft is created with its question and cases by tag; each answer says what is missing and ends with one next line", async () => {
	const bench = project();
	const bare = await bench.verb([QUESTION]);
	expect(bare.exit).toBe(EXIT.refused);
	expect(bare.text).toContain("a draft is created with its cases");
	expect(bare.next[0]).toContain("--cases 'tag:<tag>'");
	const made = await bench.verb([QUESTION], CASES);
	expect(made.exit).toBe(EXIT.done);
	expect(made.text).toContain(`exp:1 (draft) created: ${QUESTION}`);
	expect(made.text).toContain(
		"cases set to tuning set 1 (tag:dev), test set 1 (tag:held)",
	);
	expect(made.text).toContain(
		'step 1 cases is on the page: ask the person "The cases are on the page, step 1.',
	);
	expect(made.next).toEqual([OK_LINE]);
	const draft = bench.records.experiments.draft();
	expect(draft?.state).toBe("draft");
	// the baseline is the cases' current requests, never a part
	expect(draft?.mandate.baseline).toBe("tag:dev");
	expect(draft?.mandate.cases).toMatchObject({
		of: "tag:dev",
		testOf: "tag:held",
	});
	// one draft at a time
	expect((await bench.verb(["Another?"], CASES)).exit).toBe(EXIT.refused);
});

test("no baseline in a draft: refused, the cases name it; cases whose labs are not recorded yet are refused", async () => {
	const bench = project();
	await bench.verb([QUESTION], CASES);
	const named = await bench.verb([], { baseline: "w", why: "x" });
	expect(named.exit).toBe(EXIT.refused);
	expect(named.text).toContain("not a part of a draft");
	expect(named.next[0]).toContain("--cases 'tag:<tag>'");
	const counted = await bench.verb([], { cases: "6", why: "x" });
	expect(counted.text).toContain("cases: name them");
	const unknown = await bench.verb([], { cases: "tag:nope", why: "x" });
	expect(unknown.text).toContain(
		"cases: no lab tagged nope: not yet recorded; open its labs from recorded runs first, then --cases",
	);
	expect(unknown.next).toEqual([
		"gbench lab --from-runs '<graph_id>' --call '<node>' --tag nope",
	]);
});

test("recorded-cases: a case is a recorded call; a lab written by hand or imported is refused, named", async () => {
	const bench = project();
	bench.records.labs.create({
		name: "typed",
		source: { from: "new" },
		folder: join(bench.folder, "typed"),
	});
	bench.records.labs.addTags("typed", ["mixed"]);
	bench.records.labs.addTags("w", ["mixed"]);
	const mixed = await bench.verb([QUESTION], { cases: "tag:mixed", why: "x" });
	expect(mixed.exit).not.toBe(0);
	expect(mixed.text).toContain(
		"cases: 1 of tag:mixed not from the graph (typed): a case is a recorded call; open them from recorded runs instead",
	);
	expect(mixed.next).toEqual([
		"gbench lab --from-runs '<graph_id>' --call '<node>' --tag mixed-rec",
	]);
	const fine = await bench.verb([QUESTION], CASES);
	expect(fine.exit).toBe(0);
});

test("one step at a time: a later step's part is refused, the open one set and replaced, each with its why", async () => {
	const bench = project();
	await bench.verb([QUESTION], CASES);
	const early = await bench.verb([], { rubric: RUBRIC, why: "x" }, RUBRIC);
	expect(early.exit).toBe(EXIT.refused);
	expect(early.text).toContain("step 1 cases is open: one step at a time");
	expect(early.next).toEqual([OK_LINE]);
	await bench.verb([], { ok: "these cases" });
	expect((await bench.verb([], { rubric: RUBRIC }, RUBRIC)).text).toContain(
		"each part says why",
	);
	const sixJudged = JSON.stringify({
		judged: ["a", "b", "c", "d", "e", "f"].map((name) => ({ name, asks: "?" })),
	});
	expect(
		(await bench.verb([], { rubric: sixJudged, why: "x" }, sixJudged)).text,
	).toContain("at most 5");
	const set = await bench.verb(
		[],
		{ rubric: RUBRIC, why: "facts first" },
		RUBRIC,
	);
	expect(set.text).toContain("exp:1 (draft): rubric set to");
	expect(set.text).toContain("step 2 rubric is on the page");
	// the step closed: its part refused until it is opened again
	await bench.verb([], { ok: "that rubric" });
	const closed = await bench.verb([], { cases: "tag:dev", why: "x" });
	expect(closed.text).toContain(
		"step 1 cases has the person's ok: reopen it first",
	);
	expect(closed.next).toEqual(["gbench experiment --step cases"]);
	const unsaid = JSON.stringify({ budget: 1, involve: "at-end" });
	expect((await bench.verb([], { mandate: true }, unsaid)).text).toContain(
		"each part says why",
	);
	const first = await bench.verb([], { mandate: true }, MANDATE);
	expect(first.text).toContain("budget set to $0.50");
	const again = JSON.stringify({ budget: 2, why: "more cases" });
	const replaced = await bench.verb([], { mandate: true }, again);
	expect(replaced.text).toContain("exp:1 (draft): budget replaced: $2.00");
	expect(bench.records.experiments.draft()?.mandate.parts?.budget).toBe(
		"more cases",
	);
	const rubricInMandate = JSON.stringify({
		budget: 1,
		rubric: JSON.parse(RUBRIC),
	});
	expect(
		(await bench.verb([], { mandate: true }, rubricInMandate)).text,
	).toContain("the rubric is step 2's");
});

test("--ok closes the open step once set; --step opens a closed one again, the later keeping their content", async () => {
	const bench = project();
	await bench.verb([QUESTION], CASES);
	await bench.verb([], { ok: "these cases" });
	const unset = await bench.verb([], { ok: "fine" });
	expect(unset.exit).toBe(EXIT.refused);
	expect(unset.text).toContain("step 2 rubric is not set yet");
	expect(unset.next[0]).toContain("--rubric");
	await bench.verb([], { rubric: RUBRIC, why: "facts first" }, RUBRIC);
	const closed = await bench.verb([], { ok: "that rubric" });
	expect(closed.text).toContain('step 2 rubric ok: "that rubric"');
	expect(closed.text).toContain("step 3 mandate is open: set it");
	expect(closed.next[0]).toContain("--mandate");
	const draft = () => bench.records.experiments.draft() as never;
	expect(
		Experiment.setup(bench.context, draft()).wizard?.map((each) => each.state),
	).toEqual(["closed", "closed", "current", "later"]);
	const back = await bench.verb([], { step: "cases" });
	expect(back.text).toContain(
		"step 1 cases open again; rubric keeps its content and needs a new ok",
	);
	expect(back.next).toEqual([OK_LINE]);
	const wizard = Experiment.setup(bench.context, draft()).wizard;
	expect(wizard?.map((each) => each.state)).toEqual([
		"current",
		"later",
		"later",
		"later",
	]);
	expect(wizard?.[1]?.set).toBe(true);
	expect((await bench.verb([], { step: "start" })).exit).toBe(EXIT.refused);
});

test("--setup and a draft's --agreed are gone: refused, the open step's command given", async () => {
	const bench = project();
	const setup = await bench.verb([QUESTION], { setup: true }, MANDATE);
	expect(setup.exit).toBe(EXIT.refused);
	expect(setup.text).toContain(
		"--setup is gone: a draft is set one step at a time",
	);
	expect(setup.next[0]).toContain("--cases 'tag:<tag>'");
	await bench.verb([QUESTION], CASES);
	const agreed = await bench.verb([], { agreed: "go" });
	expect(agreed.exit).toBe(EXIT.refused);
	expect(agreed.text).toContain(
		"a draft's yes is the person's ok on step 4 start",
	);
	expect(agreed.next).toEqual([OK_LINE]);
	// a draft is created with step 1 alone
	const crowded = await project().verb([QUESTION], { ...CASES, budget: "1" });
	expect(crowded.exit).toBe(EXIT.refused);
	expect(crowded.text).toContain(
		"a draft is created with its cases, step 1, alone",
	);
});

test("the ok on start is the yes: the draft runs, then the baseline drawn, then the self-check", async () => {
	const bench = project();
	const all = await filled(bench);
	expect(all.text).toContain('step 3 mandate ok: "fine"');
	expect(all.text).toContain("step 4 start is on the page");
	expect(all.next).toEqual([OK_LINE]);
	const yes = await bench.verb([], { ok: "yes, go" });
	expect(yes.exit).toBe(EXIT.done);
	expect(yes.text).toContain("running, agreed: “yes, go”");
	expect(yes.text).toContain(
		"the baseline drawn, the cases' current requests (tag:dev), 3 samples a case",
	);
	expect(yes.next).toEqual(["gbench resend --tag dev --n 3 --missing"]);
	expect(bench.records.experiments.get(1)?.rubrics[0]?.humanWords).toBe(
		"yes, go",
	);
	// the baseline goes; a version waits for the self-check
	const base = Experiment.gate(bench.context, {
		lab: "w",
		variant: "w",
		kind: "counted",
		baseline: true,
	});
	expect(base.go).toBe(true);
	bench.records.tries.add({
		variant: "w",
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
		cost: 0.001,
		sentMs: 1,
		experiment: 1,
	});
	const version = Experiment.gate(bench.context, {
		lab: "w",
		variant: "w-2",
		kind: "counted",
		why: "shorter",
	});
	expect(!version.go && version.why).toContain(
		"no version before the self-check holds",
	);
	expect(!version.go && version.next).toEqual([
		"gbench compare baseline baseline",
	]);
	const selfCheck = (passed: boolean) => {
		const id = bench.records.comparisons.add(
			{ experiment: 1, a: "original", b: "original" },
			[],
			() =>
				({
					kind: "selfCheck",
					criteria: [],
					failed: { a: 0, b: 0 },
					isShort: false,
					messagesLeftOut: 0,
					casesShared: 0,
					facts: {},
					files: [],
					rubric: 1,
					selfCheck: passed ? "passed" : "failed",
				}) as never,
		);
		bench.records.comparisons.pick(id, [], { isEnded: true });
	};
	selfCheck(false);
	const failed = Experiment.gate(bench.context, {
		lab: "w",
		variant: "w-2",
		kind: "counted",
		why: "shorter",
	});
	expect(!failed.go && failed.why).toContain("revise the rubric");
	selfCheck(true);
	expect(
		Experiment.gate(bench.context, {
			lab: "w",
			variant: "w-2",
			kind: "counted",
			why: "shorter",
		}).go,
	).toBe(true);
});

test("a draft beside the running one: a flag that fits both names one; a running one keeps its parts", async () => {
	const bench = project();
	await filled(bench);
	await bench.verb([], { ok: "go" });
	await bench.verb(["Next question?"], CASES);
	const both = await bench.verb([], { rubric: RUBRIC, why: "x" }, RUBRIC);
	expect(both.exit).toBe(EXIT.refused);
	expect(both.text).toContain("exp:2 (draft) and exp:1 (running): name one");
	await bench.verb(["exp:2"], { ok: "these" });
	expect(
		(await bench.verb(["exp:2"], { rubric: RUBRIC, why: "x" }, RUBRIC)).text,
	).toContain("exp:2 (draft): rubric set to");
	expect(
		(await bench.verb(["exp:1"], { budget: "9", why: "x" })).text,
	).toContain("stay as agreed");
	expect((await bench.verb(["exp:1"], { ok: "x" })).text).toContain(
		"--ok and --step close and open a draft's steps",
	);
});

test("show '@draft' --md: plain markdown, the rubric whole, nothing missing waits for the yes", async () => {
	const bench = project();
	await filled(bench);
	const shown = Experiment.showDraft(
		bench.context,
		bench.records.experiments.draft() as never,
		true,
	);
	expect(shown.text).toContain(`# exp:1, draft: ${QUESTION}`);
	expect(shown.text).toContain("| facts | Is every fact there? |");
	expect(shown.text).toContain("| length | under 120 words |");
	expect(shown.text).not.toContain("## baseline");
	expect(shown.text).toContain(
		"The baseline is these cases' current requests, drawn after the yes.",
	);
	expect(shown.text).toContain("## Waiting for you: your ok on step 4 start");
	expect(shown.text).not.toMatch(/[─│┌]/);
	expect(Experiment.list(bench.context).experiments[0]?.waitsForHuman).toBe(
		"yes",
	);
});

test("an experiment of before: its mandate's rubric becomes rubric 1 of the series, proposed reads as draft", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-migrate-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const first = Records.open(folder, { home, clock });
	const id = first.experiments.open({
		question: "q",
		mandate: {
			question: "q",
			read: ["r"],
			budget: 1,
			involve: { mode: "at-end" },
			peers: [],
		},
	});
	const second = first.experiments.open({
		question: "q2",
		mandate: {
			question: "q2",
			read: ["r"],
			budget: 1,
			involve: { mode: "at-end" },
			peers: [],
		},
	});
	const path = join(first.project.recordsFolder, "records.sqlite");
	first.close();
	const database = new Database(path);
	const checks = [
		{ name: "facts", passesWhen: "all there", grader: "pairwise" as const },
	];
	database.run(
		"UPDATE experiments SET rubrics = NULL, state = 'agreed', agreed_at = 'then', agreed_words = 'yes', mandate = ? WHERE id = ?",
		[
			JSON.stringify({
				question: "q",
				good: "facts: all there",
				checks,
				judge: { name: "coach@1", text: "be kind" },
				read: ["r"],
				budget: 1,
				involve: { mode: "at-end" },
				peers: [],
			}),
			id,
		],
	);
	database.run(
		"UPDATE experiments SET rubrics = NULL, state = 'proposed' WHERE id = ?",
		[second],
	);
	database.close();
	const reopened = Records.open(folder, { home, clock });
	const migrated = reopened.experiments.get(id);
	expect(migrated?.rubrics).toEqual([
		{
			good: "facts: all there",
			checks: checks as never,
			judge: { name: "coach@1", text: "be kind" },
			at: "then",
			humanWords: "yes",
		},
	]);
	expect(migrated?.mandate).not.toHaveProperty("checks");
	expect(migrated?.mandate).not.toHaveProperty("good");
	expect(reopened.experiments.get(second)?.state).toBe("draft");
});

test("gbench rubric draft is gone: no verb, no route", () => {
	expect(VERB_NAMES).not.toContain("rubric" as never);
	expect("refused" in parseCommand(["rubric", "draft", "x.json"])).toBe(true);
});

test("the start's steps: a draft's, a running one's until its self-check holds; none for one from before drafts, or ended", async () => {
	const bench = project();
	await filled(bench);
	expect(
		Experiment.setup(bench.context, bench.records.experiments.get(1) as never)
			.steps.length,
	).toBe(8);
	await bench.verb([], { ok: "go" });
	expect(
		Experiment.setup(bench.context, bench.records.experiments.get(1) as never)
			.steps.length,
	).toBe(8);
	const held = bench.records.experiments.get(1);
	if (!held) throw new Error("no exp:1");
	const { parts: _, ...before } = held.mandate;
	bench.records.experiments.update(1, { mandate: before as never });
	expect(
		Experiment.setup(bench.context, bench.records.experiments.get(1) as never)
			.steps,
	).toEqual([]);
	bench.records.experiments.update(1, { state: "ended" });
	expect(Experiment.detail(bench.context, "exp:1")?.setup.steps).toEqual([]);
});

test("involvement: a draft's default is missing on both sides; a draft from before keeps the one its mandate named", async () => {
	const bench = project();
	await bench.verb([QUESTION], CASES);
	const fresh = bench.records.experiments.draft();
	if (!fresh) throw new Error("no draft");
	expect(Experiment.setup(bench.context, fresh).involve).toBeUndefined();
	expect(Experiment.setup(bench.context, fresh).missing).toContain(
		"involvement",
	);
	// as the migration leaves a proposed one: no parts recorded
	const { parts: _, ...before } = fresh.mandate;
	bench.records.experiments.update(fresh.id, {
		mandate: { ...before, involve: { mode: "at-end" } },
	});
	const now = bench.records.experiments.draft();
	if (!now) throw new Error("no draft");
	expect(Experiment.setup(bench.context, now).involve).toBeDefined();
	expect(Experiment.setup(bench.context, now).missing).not.toContain(
		"involvement",
	);
});

test("a draft of before that named its baseline apart: the tag moved into its cases, its part and step dropped", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-baseline-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const first = Records.open(folder, { home, clock });
	const id = first.experiments.open({
		question: "q",
		mandate: {
			question: "q",
			read: [],
			budget: 5,
			involve: { mode: "at-end" },
			peers: [],
			baseline: "tag:wb-summary-dev",
			cases: { count: 10, testCount: 5 },
			parts: {
				baseline: "today's coach",
				cases: "ten people",
				budget: "x",
			} as never,
			touched: "baseline" as never,
		},
	});
	first.close();
	const reopened = Records.open(folder, { home, clock });
	const { mandate } = reopened.experiments.get(id) ?? {};
	expect(mandate?.cases).toEqual({
		count: 10,
		testCount: 5,
		of: "tag:wb-summary-dev",
	});
	expect(mandate?.baseline).toBe("tag:wb-summary-dev");
	expect(mandate?.parts).toEqual({ cases: "ten people", budget: "x" });
	expect(mandate?.touched).toBe("cases");
});
