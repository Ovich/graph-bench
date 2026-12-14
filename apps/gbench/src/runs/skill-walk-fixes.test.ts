// What the walks of the skill and of the release found (2026-12-12): answers that named a command that does not settle a stop, a refused
// send that left its edit in the lab's files, counts split by round. The sends go to a closed loopback port.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type ExperimentIdea } from "@graph-bench/contracts";
import { Experiment, experimentVerb } from "../experiment";
import { decideJudged } from "../experiment/judged.test-support";
import { labVerb, resendVerb } from "../lab";
import { Records } from "../records";
import { gradeVerb } from "./grade-verb";
import { showVerb } from "./run-show";

const RUBRIC = [
	{ name: "dates", passes_when: "every date kept" },
	{ name: "tone", passes_when: "plain" },
];

function bench() {
	const home = mkdtempSync(join(tmpdir(), "gbench-walk-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let now = Date.parse("2026-12-12T10:00:00Z");
	const clock = () => {
		now += 1000;
		return new Date(now);
	};
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records } as never;
	const run = (
		verb: (context: never, request: never) => unknown,
		args: string[],
		flags: Record<string, string | boolean> = {},
		inputText?: string,
		apiKey: string | undefined = "stub-not-a-key",
	) =>
		verb(context, {
			args,
			flags,
			folder,
			inputText,
			send: { ...(apiKey ? { apiKey } : {}), baseUrl: "http://127.0.0.1:9" },
		} as never) as Promise<{ text: string; exit: number; next: string[] }>;
	const experiment = (flags: Record<string, string | boolean>) =>
		run(experimentVerb as never, [], flags);
	const open = (involve: string, more: object = {}, agreed = true) =>
		run(
			experimentVerb as never,
			["q"],
			agreed ? { agreed: "go" } : {},
			JSON.stringify({
				good: "g",
				read: ["response.text"],
				budget: 5,
				involve,
				...more,
			}),
		);
	const lab = (name: string) =>
		run(
			labVerb as never,
			[],
			{ "from-request": `${name}.json`, as: name },
			JSON.stringify({
				model: "claude-haiku-5-5",
				max_tokens: 200,
				system: [{ type: "text", text: "Be brief." }],
				messages: [{ role: "user", content: "hi" }],
			}),
		);
	const resend = (
		typed: string,
		flags: Record<string, string | boolean> = {},
		key?: string,
	) => run(resendVerb as never, [typed], { n: "1", ...flags }, undefined, key);
	const verdict = (args: string[], flags: Record<string, string> = {}) =>
		run(decideJudged as never, args, flags);
	const file = (name: string, of: string) =>
		join(records.labs.get(name)?.folder ?? "", of);
	return {
		...{ records, context, run, experiment, open, lab, resend, verdict, file },
	};
}

type Bench = ReturnType<typeof bench>;
const SET = { set: "params.json:max_tokens=90" };
const tokensIn = (b: Bench) =>
	JSON.parse(readFileSync(b.file("a", "params.json"), "utf8")).max_tokens;
const system = "system[0].system.md";

test("a send stopped by a proposal, a keep or an ask names the command that settles it", async () => {
	for (const [involve, kind, settles] of [
		["together", "next", "gbench decide v:a-2 go-on|keep|drop --agreed"],
		["on [keep]", "keep", "gbench decide v:a-2 go-on|keep|drop --agreed"],
		["at-end", "ask", "gbench experiment --answer '<their words>'"],
	] as const) {
		const b = bench();
		await b.lab("a");
		await b.open(involve);
		await b.resend("a", { ...SET, why: "x" });
		await b.verdict(["v:a-2", kind, "what"]);
		const stopped = await b.resend("v:a-2");
		expect(stopped.exit).toBe(EXIT.waitingOnPerson);
		expect(stopped.text).toContain(settles);
		expect(stopped.text).not.toContain("--asked");
	}
	// the mode's own count is still answered by a question
	const b = bench();
	await b.lab("a");
	await b.open("every 1 rounds");
	await b.resend("a");
	expect((await b.resend("a")).text).toContain("--asked");
});

test("an answer never says lifted while something still waits: it says what, and how to settle it", async () => {
	const b = bench();
	await b.lab("a");
	await b.open("together");
	await b.resend("a", { ...SET, why: "x" });
	await b.verdict(["v:a-2", "keep", "good"]);
	const answers: Record<string, string>[] = [
		{ asked: "Keep it?", answer: "yes" },
		{ answer: "yes keep it" },
	];
	for (const flags of answers) {
		const said = await b.experiment(flags);
		expect(said.text).not.toContain("lifted");
		expect(said.text).toContain("the proposal to keep v:a-2 waits");
		expect(said.text).toContain("gbench decide v:a-2 go-on|keep|drop --agreed");
	}
	// outside together an asked answer does lift a keep, and says so
	const other = bench();
	await other.lab("a");
	await other.open("on [keep]");
	await other.resend("a", { ...SET, why: "x" });
	await other.verdict(["v:a-2", "keep", "good"]);
	const lifted = await other.experiment({ asked: "go on?", answer: "yes" });
	expect(lifted.text).toContain("lifted: a keep of v:a-2");
});

test("a refused send leaves the lab's files as they were, whatever refused it; an edit made by hand stays", async () => {
	const refusals: Record<string, (b: Bench) => Promise<{ exit: number }>> = {
		"not agreed": async (b) => {
			await b.open("at-end", {}, false);
			return b.resend("a", SET);
		},
		"no experiment": (b) => b.resend("a", SET),
		"no key": async (b) => {
			await b.open("at-end");
			return b.resend("a", SET, "");
		},
		paused: async (b) => {
			await b.open("at-end");
			Experiment.pause(b.context);
			return b.resend("a", SET);
		},
		budget: async (b) => {
			await b.open("at-end", { budget: 0.000001 });
			b.records.tries.add({
				variant: "z",
				round: 1,
				n: 1,
				kind: "try",
				status: "answered",
				cost: 1,
				sentMs: 1,
				experiment: 1,
			});
			return b.resend("a", SET);
		},
		waiting: async (b) => {
			await b.open("together");
			await b.lab("o");
			await b.resend("o", { ...SET, why: "x" });
			await b.verdict(["v:o-2", "drop", "no"]);
			return b.resend("a", { ...SET, why: "y" });
		},
		"another idea open": async (b) => {
			await b.open("together");
			await b.lab("o");
			await b.resend("o", { ...SET, why: "x" });
			return b.resend("a", { ...SET, why: "y" });
		},
		"a patch": (b) =>
			b.resend("a", {
				patch: '[{"at":"system[0]","old":"brief","new":"long"}]',
			}),
		dry: (b) => b.resend("a", { ...SET, dry: true }),
	};
	for (const [name, refuse] of Object.entries(refusals)) {
		const b = bench();
		await b.lab("a");
		writeFileSync(b.file("a", system), "Be brief, by hand.");
		const { exit } = await refuse(b);
		if (name !== "dry") expect([name, exit]).not.toEqual([name, EXIT.done]);
		expect([name, tokensIn(b)]).toEqual([name, 200]);
		expect([name, readFileSync(b.file("a", system), "utf8")]).toEqual([
			name,
			"Be brief, by hand.",
		]);
	}
	// sent, the edit is the lab's, as before
	const b = bench();
	await b.lab("a");
	await b.open("at-end");
	await b.resend("a", { ...SET, why: "x" });
	expect(b.records.variants.get("a-2")).toBeDefined();
	expect(tokensIn(b)).toBe(90);
});

test("show '@exp' adds up a case's counts over its rounds, per grader and check", async () => {
	const b = bench();
	await b.lab("a");
	await b.open("at-end", { good: RUBRIC });
	for (const round of [1, 2])
		b.records.tries.add({
			variant: "a-2",
			round,
			n: round,
			kind: "try",
			status: "answered",
			sentMs: round,
			experiment: 1,
		});
	b.records.variants.add({
		name: "a-2",
		lab: "a",
		parent: "a",
		why: "x",
		snapshot: "s",
		changes: [],
	});
	for (const [n, mark] of [
		["1", "pass"],
		["2", "fail"],
	] as const)
		for (const check of ["dates", "tone"])
			await b.run(gradeVerb as never, [`v:a-2/t:${n}`, mark], {
				why: "w",
				by: "judge",
				check,
			});
	const { text } = Experiment.show(b.context, "@exp", undefined);
	expect(text).toContain(
		"cases: v:a-2 (dates 1 pass / 2 graded (by judge); tone 1 pass / 2 graded (by judge))",
	);
});

test("a proposed rubric is tried on a baseline before the wait; a plain good only waits", async () => {
	const b = bench();
	await b.lab("a");
	const proposed = await b.open("at-end", { good: RUBRIC }, false);
	expect(proposed.next).toEqual(["gbench resend a", "gbench wait '@exp'"]);
	b.records.variants.add({ name: "a", lab: "a", snapshot: "s", changes: [] });
	b.records.tries.add({
		variant: "a",
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
		sentMs: 1,
	});
	const again = await b.open("at-end", { good: RUBRIC }, false);
	expect(again.next).toEqual(["gbench show v:a --blind", "gbench wait '@exp'"]);
	const plain = bench();
	await plain.lab("a");
	expect((await plain.open("at-end", {}, false)).next).toEqual([
		"gbench wait '@exp'",
	]);
});

test("a lab never sent, named by its variant, points to the send that makes it", async () => {
	const b = bench();
	await b.lab("a");
	const sent = await b.resend("v:a");
	expect(sent.exit).toBe(EXIT.refused);
	expect(sent.next).toEqual(["gbench resend a"]);
	expect((await b.run(showVerb as never, ["v:a"])).next).toEqual([
		"gbench resend a",
	]);
	// another name still gets the closest one
	expect((await b.resend("lab-aa")).next).not.toEqual(["gbench resend a"]);
});

test("a variant that starts from a dropped one says so; from a kept or undecided one, nothing", async () => {
	const b = bench();
	await b.lab("a");
	await b.open("at-end");
	await b.resend("a", { ...SET, why: "x" });
	const tokens = (n: number) => ({ set: `params.json:max_tokens=${n}` });
	const undecided = await b.resend("a", { ...tokens(80), why: "y" });
	expect(undecided.text).not.toContain("starts from");
	await b.verdict(["v:a-3", "drop", "no"]);
	const dry = await b.resend("a", { ...tokens(70), why: "z", dry: true });
	expect(dry.text).toContain("starts from v:a-3, dropped");
	const next = await b.resend("a", { ...tokens(70), why: "z" });
	expect(next.text).toContain("starts from v:a-3, dropped");
	expect(b.records.variants.get("a-4")?.parent).toBe("a-3");
});

/** An answered try round as a resend records it: `a` is lab a's baseline, `a-2` a change of it. */
function sent(b: Bench, variant: string, why?: string, response?: unknown) {
	const lab = variant.replace(/-\d+$/, "");
	b.records.variants.add({
		name: variant,
		lab,
		...(variant === lab ? {} : { parent: lab }),
		...(why ? { why } : {}),
		snapshot: "s",
		changes: [],
	});
	const experiment = b.records.experiments.current()?.id;
	b.records.tries.add({
		variant,
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
		sentMs: Date.parse("2026-12-12T11:00:00Z") + sentRounds++ * 1000,
		response: response ?? { content: [{ type: "text", text: "hello" }] },
		...(experiment === undefined ? {} : { experiment }),
	});
}
let sentRounds = 0;
const shownIn = (b: Bench) =>
	Experiment.show(b.context, "@exp", undefined).data as {
		ideas: ExperimentIdea[];
		originals: ExperimentIdea[];
	};
const ideasIn = (b: Bench) => shownIn(b).ideas;
const grade = (b: Bench, target: string, flags: Record<string, string>) =>
	b.run(gradeVerb as never, [target, "pass"], { why: "w", ...flags });

test("each version carries its own match, never the lab's latest", async () => {
	const b = bench();
	await b.lab("a");
	await b.open("at-end");
	sent(b, "a");
	sent(b, "a-2", "x");
	b.records.variants.update("a", { match: { verdict: "matches" } });
	b.records.variants.update("a-2", {
		match: { verdict: "differs", byTokens: 18 },
	});
	const shown = shownIn(b);
	const matches = [...shown.ideas, ...shown.originals].flatMap((idea) =>
		idea.cases.map((each) => [each.variant, each.match?.verdict]),
	);
	expect(matches).toEqual([
		["a-2", "differs"],
		["a", "matches"],
	]);
});

test("an answered ask is with its idea: the question, the person's words", async () => {
	const b = bench();
	await b.lab("a");
	await b.open("at-end");
	sent(b, "a-2", "x");
	sent(b, "a-3", "y");
	await b.verdict(["v:a-2", "ask", "Are names needed?"]);
	expect(ideasIn(b).every((idea) => !idea.asked)).toBe(true);
	await b.experiment({ answer: "yes, all of them" });
	await b.experiment({ answer: "and be quick" });
	const asked = new Map(ideasIn(b).map((idea) => [idea.why, idea.asked]));
	expect(asked.get("x")).toMatchObject([
		{ question: "Are names needed?", words: "yes, all of them" },
	]);
	expect(asked.get("y")).toBeUndefined();
});

test("a baseline sent before its lab was filled says what it went without, and how the filled one goes", async () => {
	const b = bench();
	await b.lab("a");
	writeFileSync(b.file("a", "tools.json"), '[{"name":"t","input_schema":{}}]');
	const baseline = await b.resend("a");
	expect(baseline.text).toContain("sent without: tools.json, format.json");
	expect(baseline.text).toContain("gbench resend a --why");
	const dry = await b.resend("a", { dry: true });
	expect(dry.text).toContain("would send without: format.json");
	await b.open("at-end");
	const filled = await b.resend("a", { why: "its tools" });
	expect(filled.text).toContain("sent without: format.json");
	expect(filled.text).not.toContain("sent without: tools.json");
});

test("--answers gives a reply that is only a tool call as the blind read does, never null", async () => {
	const b = bench();
	await b.lab("a");
	await b.open("at-end");
	const call = { type: "tool_use", id: "t1", name: "book", input: { day: 3 } };
	sent(b, "a", undefined, { content: [call] });
	const shown = (await b.run(showVerb as never, ["v:a"], {
		answers: true,
	})) as unknown as { text: string; data: { sides: { tries: unknown[] }[] } };
	expect(shown.data.sides[0]?.tries).toMatchObject([
		{
			text: `[tool_use {"type":"tool_use","name":"book","input":{"day":3}}]`,
			parsed: null,
		},
	]);
	expect(shown.text).toContain('"name":"book"');
	expect(shown.text).not.toMatch(/^\s*null$/m);
});

test("an idea of two cases is judged once both are", async () => {
	const b = bench();
	await b.lab("a");
	await b.lab("o");
	await b.open("at-end", {
		good: RUBRIC,
		peers: [{ name: "p", looks_for: "x" }],
	});
	sent(b, "a-2", "x");
	sent(b, "o-2", "x");
	await b.verdict(["v:a-2", "next", "good"]);
	const judge = async (variant: string) => {
		for (const { name: check } of RUBRIC)
			await grade(b, `v:${variant}/t:1`, { by: "p", check });
	};
	await judge("a-2");
	expect(ideasIn(b)[0]?.judged).toBe("self-judged");
	await judge("o-2");
	expect(ideasIn(b)[0]?.judged).toBeUndefined();
});

test("after the end: a verdict says the experiment ended, and a keep left unconfirmed gets no hint to confirm it", async () => {
	const b = bench();
	await b.lab("a");
	await b.open("at-end");
	sent(b, "a-2", "x");
	await b.verdict(["v:a-2", "keep", "good"]);
	const ended = await b.experiment({ end: true });
	expect(ended.text).toContain("keeps the person did not confirm: v:a-2");
	expect(ended.text).not.toContain("--asked");
	const late = await b.verdict(["v:a-2", "keep"], { agreed: "yes" });
	expect(late.exit).toBe(EXIT.refused);
	expect(late.text).toContain("exp:1 ended");
	expect(late.next).toEqual(["gbench show exp:1"]);
});

test("a peer is asked once per idea it has not read, never for a baseline nor another case", async () => {
	const b = bench();
	for (const name of ["a", "o"]) await b.lab(name);
	await b.open("at-end", { peers: [{ name: "p", looks_for: "x" }] });
	for (const variant of ["a", "o"]) sent(b, variant);
	for (const variant of ["a-2", "o-2"]) sent(b, variant, "x");
	const shown = () => Experiment.show(b.context, "@exp", undefined);
	const peerLines = () =>
		shown().next.filter((line) => line.includes("--by p"));
	expect(peerLines()).toEqual(["gbench show v:o-2 --brief --by p"]);
	await b.verdict(["v:a-2", "next", "fine"], { by: "p" });
	expect(peerLines()).toEqual([]);
	expect(shown().text).not.toContain("not filed");
});

test("a lab opened from a version has nothing to compare, sent or not", async () => {
	const b = bench();
	await b.lab("a");
	await b.resend("a");
	await b.run(labVerb as never, ["v:a"], { as: "n" });
	const { text } = await b.run(showVerb as never, ["lab:n"]);
	expect(text).toContain("match: nothing to compare");
	expect(text).toContain("opened from v:a");
});

test("a blind file ends with its last reply", async () => {
	const b = bench();
	await b.lab("a");
	await b.open("at-end");
	sent(b, "a");
	const blind = await b.run(showVerb as never, ["v:a"], { blind: true });
	expect(blind.text).toEndWith("    hello");
	expect(blind.next).toEqual([]);
});
