// Starting an experiment: a draft created by its question and cases (by tag), its parts set and replaced, the person's
// yes refused while a part is missing, the baseline the cases' current requests, versions gated by the self-check.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, VERB_NAMES, type VerbRequest } from "@graph-bench/contracts";
import { parseCommand } from "../lib/verb-table";
import { Records } from "../records";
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

const CASES = { cases: "tag:dev", held: "tag:held", why: "two people" };

async function filled(bench: ReturnType<typeof project>) {
	await bench.verb([QUESTION], CASES);
	await bench.verb([], { rubric: RUBRIC, why: "facts first" }, RUBRIC);
	await bench.verb([], { budget: "0.5", why: "a pilot" });
	return bench.verb([], { involve: "at-end", why: "they read the end" });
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
		"cases set to 1 to tune on (tag:dev), 1 held out (tag:held)",
	);
	expect(made.text).toContain(
		"missing before the person's yes: rubric, budget, involvement",
	);
	expect(made.next).toHaveLength(1);
	expect(made.next[0]).toContain("--rubric");
	const draft = bench.records.experiments.draft();
	expect(draft?.state).toBe("draft");
	// the baseline is the cases' current requests, never a part
	expect(draft?.mandate.baseline).toBe("tag:dev");
	expect(draft?.mandate.cases).toMatchObject({
		of: "tag:dev",
		heldOf: "tag:held",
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
		"cases: no lab tagged nope: not yet recorded; send or import its labs first (outside the experiment), then --cases",
	);
	expect(unknown.next).toEqual(["gbench lab --help"]);
});

test("parts set in any order, each with its why, each replacing the one before; a flag without --why is refused", async () => {
	const bench = project();
	await bench.verb([QUESTION], CASES);
	expect((await bench.verb([], { budget: "1" })).text).toContain(
		"each part says why",
	);
	const set = await bench.verb([], { budget: "1", why: "a start" });
	expect(set.text).toContain("exp:1 (draft): budget set to $1.00");
	const replaced = await bench.verb([], { budget: "2", why: "more cases" });
	expect(replaced.text).toContain("exp:1 (draft): budget replaced: $2.00");
	expect(bench.records.experiments.draft()?.mandate.parts?.budget).toBe(
		"more cases",
	);
	const sixJudged = JSON.stringify({
		judged: ["a", "b", "c", "d", "e", "f"].map((name) => ({ name, asks: "?" })),
	});
	expect(
		(await bench.verb([], { rubric: sixJudged, why: "x" }, sixJudged)).text,
	).toContain("at most 5");
});

test("a setup file, re-sent whole: each part changed, unchanged or replaced", async () => {
	const bench = project();
	const file = (budget: number) =>
		JSON.stringify({
			cases: { of: "tag:dev", held: "tag:held" },
			rubric: JSON.parse(RUBRIC),
			budget,
			involve: "at-end",
			why: "kept in the repo",
		});
	const first = await bench.verb([QUESTION], { setup: true }, file(1));
	expect(first.text).toContain("cases set to 1 to tune on");
	expect(first.text).toContain("nothing missing");
	const again = await bench.verb([], { setup: true }, file(2));
	expect(again.text).toContain("cases unchanged:");
	expect(again.text).toContain("rubric unchanged:");
	expect(again.text).toContain("budget replaced: $2.00");
});

test("the person's yes is refused while a part is missing, naming each; then the baseline drawn, then the self-check", async () => {
	const bench = project();
	await bench.verb([QUESTION], CASES);
	const early = await bench.verb([], { agreed: "go" });
	expect(early.exit).toBe(EXIT.refused);
	expect(early.text).toContain(
		"cannot be agreed yet, missing: rubric, budget, involvement",
	);
	const all = await filled(bench);
	expect(all.next).toEqual(["gbench experiment --agreed '<their words>'"]);
	const yes = await bench.verb([], { agreed: "yes, go" });
	expect(yes.exit).toBe(EXIT.done);
	expect(yes.text).toContain('exp:1 agreed, running: "yes, go"');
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
	await bench.verb([], { agreed: "go" });
	await bench.verb(["Next question?"], CASES);
	const both = await bench.verb([], { rubric: RUBRIC, why: "x" }, RUBRIC);
	expect(both.exit).toBe(EXIT.refused);
	expect(both.text).toContain("exp:2 (draft) and exp:1 (running): name one");
	expect(
		(await bench.verb(["exp:2"], { rubric: RUBRIC, why: "x" }, RUBRIC)).text,
	).toContain("exp:2 (draft): rubric set to");
	expect(
		(await bench.verb(["exp:1"], { budget: "9", why: "x" })).text,
	).toContain("stay as agreed");
	// cases fit the draft alone
	expect((await bench.verb([], { cases: "tag:dev", why: "x" })).text).toContain(
		"exp:2 (draft): cases replaced: 1 to tune on (tag:dev), 0 held out",
	);
	expect((await bench.verb([], { agreed: "go" })).text).toContain(
		"missing: budget, involvement",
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
	expect(shown.text).toContain("## Waiting for you: your yes");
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
	const checks = [{ name: "facts", passesWhen: "all there", by: "judge" }];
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
	await bench.verb([], { agreed: "go" });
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
	const set = await bench.verb([], { budget: "5", why: "test" });
	expect(set.text).toContain("missing before the person's yes: rubric");
	expect(set.text).not.toContain("involvement");
	const now = bench.records.experiments.draft();
	if (!now) throw new Error("no draft");
	expect(Experiment.setup(bench.context, now).involve).toBeDefined();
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
			cases: { count: 10, held: 5 },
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
		held: 5,
		of: "tag:wb-summary-dev",
	});
	expect(mandate?.baseline).toBe("tag:wb-summary-dev");
	expect(mandate?.parts).toEqual({ cases: "ten people", budget: "x" });
	expect(mandate?.touched).toBe("cases");
});
