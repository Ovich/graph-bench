// Ideas, proposals and who judged (ideas-and-judge#1265), over the records as the lab writes them; nothing is sent.
// The clock moves a second at each read, so what came after what is said by the times, as in real use.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	EXIT,
	type ExperimentDetail,
	type ExperimentIdea,
	ideasOf,
	originalsOf,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Experiment, experimentVerb } from "../experiment";
import { decideJudged } from "../experiment/judged.test-support";
import { Lab } from "../lab";
import { Records } from "../records";
import { gradeVerb } from "./grade-verb";

const RUBRIC = [
	{ name: "dates", passes_when: "every date kept" },
	{ name: "amounts", passes_when: "every amount kept" },
	{ name: "length", passes_when: "under 120 words", by: "script" },
];

interface Options {
	good?: unknown;
	peers?: string[];
	propose?: boolean;
}

async function bench(involve: string, options: Options = {}) {
	const home = mkdtempSync(join(tmpdir(), "gbench-ideas-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let now = Date.parse("2026-12-12T10:00:00Z");
	const clock = () => {
		now += 1000;
		return new Date(now);
	};
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	const ask = (
		verb: VerbRequest["verb"],
		args: string[],
		flags: Record<string, string> = {},
		inputText?: string,
	) => ({ verb, args, flags, folder, ...(inputText ? { inputText } : {}) });
	const lab = (name: string) => {
		if (!records.labs.get(name))
			records.labs.create({
				name,
				source: { from: "new" },
				folder: join(folder, name),
			});
	};
	const open = (question = "q", good: unknown = options.good ?? "g") =>
		experimentVerb(
			context,
			ask(
				"experiment",
				[question],
				options.propose ? {} : { agreed: "go" },
				JSON.stringify({
					good,
					read: ["response.text"],
					budget: 5,
					involve,
					peers: (options.peers ?? []).map((name) => ({
						name,
						looks_for: "x",
					})),
				}),
			),
		);
	const gate = (
		variant: string,
		why?: string,
		kind: "counted" | "ask" = "counted",
	) => {
		const baseline = !/-\d+$/.test(variant);
		return Experiment.gate(context, {
			lab: variant.replace(/-\d+$/, ""),
			variant,
			kind,
			...(why ? { why } : {}),
			...(baseline ? { baseline } : {}),
		});
	};
	/** A round as a resend records it: `a` is lab a's baseline, `a-2` a change of it. */
	const send = (
		variant: string,
		why?: string,
		{
			tries = 2,
			kind = "try" as "try" | "ask",
			sending = 0,
			edit,
		}: {
			tries?: number;
			kind?: "try" | "ask";
			sending?: number;
			edit?: string;
		} = {},
	) => {
		const name = variant.replace(/-\d+$/, "");
		lab(name);
		if (!records.variants.get(variant))
			records.variants.add({
				name: variant,
				lab: name,
				...(variant === name ? {} : { parent: name }),
				snapshot: "s",
				changes: edit ? [{ file: "user.md", change: "text", edit }] : [],
				...(why ? { why } : {}),
			});
		const experiment = records.experiments.current()?.id;
		const round = records.tries.lastRoundOf(variant) + 1;
		const before = kind === "ask" ? 0 : records.tries.lastTryNumberOf(variant);
		for (let n = 1; n <= tries; n++)
			records.tries.add({
				variant,
				round,
				n: before + n,
				kind,
				status: n > tries - sending ? "sending" : "answered",
				cost: 0.001,
				sentMs: clock().getTime(),
				response: {
					model: "claude-secret-model",
					content: [{ type: "text", text: `reply ${variant} ${n}` }],
				},
				...(experiment === undefined ? {} : { experiment }),
			});
	};
	const verdict = (args: string[], flags: Record<string, string> = {}) =>
		decideJudged(context, ask("verdict", args, flags));
	const experiment = (flags: Record<string, string>) =>
		experimentVerb(context, ask("experiment", [], flags));
	const grade = (
		target: string,
		by: string,
		flags: Record<string, string> = {},
	) =>
		gradeVerb(
			context as never,
			ask("grade", [target, "pass"], { why: "w", by, ...flags }) as never,
		);
	const detail = (id = "exp:1") =>
		Experiment.detail(context, id) as ExperimentDetail;
	const ideas = (id?: string) => ideasOf(detail(id));
	const idea = (why: string) =>
		ideas().find((each) => each.why === why) as ExperimentIdea;
	const show = (by?: string) => Experiment.show(context, "@exp", by).text;
	return {
		...{ records, context, open, gate, send, verdict, experiment },
		...{ grade, detail, ideas, idea, show },
	};
}

const exitOf = (gated: { go: boolean; exit?: number }) =>
	gated.go ? EXIT.done : gated.exit;

test("a refused keep stops blocking sends once the person overruled it, and reads as proposed, not waiting", async () => {
	for (const involve of ["on [keep]", "together", "every 9 rounds"]) {
		const b = await bench(involve);
		await b.open();
		b.send("a-2", "shorter");
		expect((await b.verdict(["v:a-2", "keep", "good"])).exit).toBe(
			EXIT.waitingOnPerson,
		);
		expect(exitOf(b.gate("a-3", "other"))).toBe(EXIT.waitingOnPerson);
		expect(b.show()).toContain("keep waiting on the person");
		await b.verdict(["v:a-2", "drop"], { agreed: "no, drop it" });
		expect(exitOf(b.gate("a-3", "other"))).toBe(EXIT.done);
		const shown = b.show();
		expect(shown).not.toContain("waiting on the person");
		expect(shown).toContain("v:a-2  keep: good  by the agent  proposed");
		expect(b.records.verdicts.of(1).map((each) => each.kind)).toEqual([
			"keep",
			"drop",
		]);
		// the finding is kept with the person's own decision
		expect(b.idea("shorter")).toMatchObject({
			standing: "dropped",
			found: "good",
			proposed: "keep",
			words: { words: "no, drop it" },
		});
	}
});

test("together: cases of one idea go one after another, another idea is refused, then the proposal stops every send", async () => {
	const b = await bench("together");
	await b.open();
	b.send("a", "shorter"); // the first resend --why stores it on the baseline too
	expect(exitOf(b.gate("b-2", "other"))).toBe(EXIT.done);
	b.send("a-2", "shorter");
	expect(exitOf(b.gate("b"))).toBe(EXIT.done);
	b.send("b");
	expect(exitOf(b.gate("b-2", " shorter "))).toBe(EXIT.done);
	b.send("b-2", " shorter ");
	const other = b.gate("a-3", "other");
	expect(exitOf(other)).toBe(EXIT.refused);
	expect(!other.go && other.why).toContain('no verdict yet on "shorter"');
	expect(exitOf(b.gate("a-3"))).toBe(EXIT.refused);
	expect(Experiment.withYou(b.context)).toBe(false);

	const filed = await b.verdict(["v:a-2", "next", "8 of 10"], {
		// biome-ignore lint/suspicious/noThenProperty: the flag's name, `--then`.
		then: "dates",
	});
	expect(filed.exit).toBe(EXIT.waitingOnPerson);
	expect(filed.text).toContain("(its 2 cases)");
	expect(Experiment.withYou(b.context)).toBe(true);
	for (const [variant, why] of [
		["a-3", "other"],
		["a-2", "shorter"],
		["b", undefined],
	] as const)
		expect(exitOf(b.gate(variant, why))).toBe(EXIT.waitingOnPerson);
	expect(b.idea("shorter")).toMatchObject({
		standing: "your call",
		nextMove: "dates",
	});
	expect(b.idea("shorter").cases.map((each) => each.variant)).toEqual([
		"b-2",
		"a-2",
	]);

	// filed again before they answer: the newest is the proposal
	await b.verdict(["v:b-2", "drop", "6 of 10"]);
	expect(b.idea("shorter").found).toBe("6 of 10");
	// an answer does not decide a proposal
	await b.experiment({ asked: "ok?", answer: "hm" });
	expect(exitOf(b.gate("a-3", "other"))).toBe(EXIT.waitingOnPerson);
	await b.verdict(["v:a-2", "drop"], { agreed: "yes" });
	expect(b.idea("shorter")).toMatchObject({
		standing: "dropped",
		found: "6 of 10",
	});
	expect(b.idea("shorter").proposed).toBeUndefined();
	expect(exitOf(b.gate("a-3", "other"))).toBe(EXIT.done);

	// asking a decided idea's try does not open it again; a new case does
	b.send("a-2", "shorter", { kind: "ask", tries: 1 });
	expect(exitOf(b.gate("a-3", "other"))).toBe(EXIT.done);
	b.send("c-2", "shorter");
	expect(exitOf(b.gate("a-3", "other"))).toBe(EXIT.refused);
});

test("together: an old experiment asks for its newest idea only", async () => {
	const b = await bench("together");
	await b.open();
	for (const at of [2, 3, 4]) b.send(`a-${at}`, `idea ${at}`);
	await b.verdict(["v:a-4", "drop", "no"], { agreed: "ok" });
	expect(exitOf(b.gate("a-5", "idea 5"))).toBe(EXIT.done);
});

test("a batch under together is refused whole when it holds two ideas; baselines count as none", async () => {
	const b = await bench("together");
	await b.open();
	const send = (variant: string, why?: string, baseline?: boolean) => ({
		lab: "a",
		variant,
		kind: "counted" as const,
		...(why ? { why } : {}),
		...(baseline ? { baseline } : {}),
	});
	const two = Experiment.gateAll(b.context, [
		send("a-2", "x"),
		send("b-2", "y"),
	]);
	expect(exitOf(two)).toBe(EXIT.refused);
	const one = Experiment.gateAll(b.context, [
		send("a", undefined, true),
		send("a-2", "x"),
		send("b-2", "x"),
	]);
	expect(one).toEqual({ go: true, experiment: 1 });
});

test("ask stops every mode until any answer; at-end a keep never stops and is left to confirm", async () => {
	for (const involve of ["together", "at-end", "on [keep]", "every 9 rounds"]) {
		const b = await bench(involve);
		await b.open();
		b.send("a-2", "x");
		const asked = await b.verdict(["v:a-2", "ask", "which reader?"]);
		expect(asked.exit).toBe(EXIT.waitingOnPerson);
		expect(b.idea("x")).toMatchObject({
			standing: "your call",
			found: "which reader?",
		});
		expect(exitOf(b.gate("a-3", "x"))).toBe(EXIT.waitingOnPerson);
		const answered = await b.experiment({ answer: "the auditor" });
		expect(answered.text).toContain("asked on v:a-2: which reader?");
		expect(exitOf(b.gate("a-3", "x"))).toBe(EXIT.done);
		expect(b.idea("x").standing).toBeUndefined();
		expect(b.idea("x").status).toBe("no verdict yet");
		expect(b.detail().personWords.at(-1)).toMatchObject({
			asked: "which reader?",
			words: "the auditor",
		});
	}
	const b = await bench("at-end");
	await b.open();
	b.send("a-2", "x");
	const keep = await b.verdict(["v:a-2", "keep", "good"]);
	expect(keep.exit).toBe(EXIT.done);
	expect(exitOf(b.gate("a-3", "y"))).toBe(EXIT.done);
	expect(b.detail().state).toBe("running");
	expect(b.idea("x").standing).toBe("to confirm");
	const ended = await experimentVerb(b.context, {
		verb: "experiment",
		args: [],
		flags: { end: true },
		folder: ".",
	});
	expect(ended.text).toContain("keeps the person did not confirm: v:a-2");
	expect(b.idea("x")).toMatchObject({ status: "ended before you decided" });
	expect(b.idea("x").standing).toBeUndefined();
});

test("an answered ask brings back the verdict before it; a decided idea stays decided under together", async () => {
	for (const involve of ["at-end", "together", "on [keep]"]) {
		const b = await bench(involve);
		await b.open();
		b.send("a-2", "x");
		await b.verdict(["v:a-2", "next", "8 of 10"], { agreed: "go on" });
		expect(b.idea("x").standing).toBe("next");
		await b.verdict(["v:a-2", "ask", "which reader?"]);
		expect(b.idea("x").standing).toBe("your call");
		expect(exitOf(b.gate("a-3", "y"))).toBe(EXIT.waitingOnPerson);
		await b.experiment({ answer: "the auditor" });
		expect(b.idea("x")).toMatchObject({ standing: "next", found: "8 of 10" });
		expect(b.show()).toContain("v:a-2  next: 8 of 10");
		expect(b.show()).toContain("ask: which reader?  by the agent  answered");
		expect(exitOf(b.gate("a-3", "y"))).toBe(EXIT.done);
	}
	// a proposal the ask came after waits again once it is answered
	const b = await bench("together");
	await b.open();
	b.send("a-2", "x");
	await b.verdict(["v:a-2", "keep", "good"]);
	await b.verdict(["v:a-2", "ask", "which reader?"]);
	await b.experiment({ answer: "the auditor" });
	expect(b.idea("x")).toMatchObject({ standing: "your call", found: "good" });
	await b.verdict(["v:a-2", "drop"], { agreed: "no" });
	expect(b.idea("x")).toMatchObject({ standing: "dropped", proposed: "keep" });
});

test("a waiting verdict a changed round was sent after no longer stops; peers cannot ask, an ask takes no --agreed", async () => {
	const b = await bench("on [keep]", { peers: ["editor"] });
	await b.open();
	b.send("a-2", "x");
	expect((await b.verdict(["v:a-2", "ask", "?"], { by: "editor" })).exit).toBe(
		EXIT.refused,
	);
	expect((await b.verdict(["v:a-2", "ask", "?"], { agreed: "y" })).exit).toBe(
		EXIT.refused,
	);
	await b.verdict(["v:a-2", "keep", "good"]);
	b.send("a-3", "y"); // an older bench let it go
	expect(exitOf(b.gate("a-4", "z"))).toBe(EXIT.done);
	expect(b.idea("x").standing).toBe("to confirm");
});

test("words given unasked are kept verbatim and lift no keep and no flag; an asked answer lifts both, outside together", async () => {
	const b = await bench("on [keep, out-of-mandate]");
	await b.open();
	b.send("a-2", "x");
	await b.verdict(["v:a-2", "keep", "good"]);
	await b.experiment({ flag: "out-of-mandate", why: "another model" });
	await b.experiment({ answer: "look at the long threads" });
	const stopped = b.gate("a-3", "y");
	expect(!stopped.go && stopped.why).toContain("a keep of v:a-2");
	expect(!stopped.go && stopped.why).toContain("out-of-mandate");
	const words = b.detail().personWords.at(-1);
	expect(words).toMatchObject({
		on: "answer",
		words: "look at the long threads",
	});
	expect(words?.asked).toBeUndefined();
	expect(b.show()).toContain('the person: "look at the long threads"');
	await b.experiment({ asked: "go on?", answer: "yes" });
	expect(exitOf(b.gate("a-3", "y"))).toBe(EXIT.done);
	expect(b.idea("x").standing).toBe("to confirm");
});

test("ideas: one why is one idea, an import's own why and none are the variant's, asks fold in, statuses say where each is", async () => {
	const b = await bench("at-end", { peers: ["editor", "checker"] });
	await b.open();
	b.send("a", "x");
	b.send("a-2", "x");
	b.send("b-2", "x");
	b.send("b-2", "x", { kind: "ask", tries: 1 });
	b.send("c-2", "imported req.json");
	b.send("d-2", "imported my request v2.json");
	b.send("e-2", undefined, { tries: 4, sending: 3 });
	const ideas = b.ideas();
	expect(ideas.map((each) => each.why ?? each.cases[0]?.variant)).toEqual([
		"e-2",
		"d-2",
		"c-2",
		"x",
	]);
	expect(ideas.map((each) => each.standing ?? each.status)).toEqual([
		"sending",
		"peers 0 of 2",
		"peers 0 of 2",
		"peers 0 of 2",
	]);
	// the recorded call sent unchanged is an original, never an idea
	expect(originalsOf(b.detail()).map((each) => each.standing)).toEqual([
		"baseline",
	]);
	expect(b.idea("x").cases.map((each) => each.variant)).toEqual(["b-2", "a-2"]);
	expect(b.idea("x").cases[0]?.rounds).toHaveLength(2);
	await b.verdict(["v:a-2", "keep", "fine"], { by: "editor" });
	expect(b.idea("x").status).toBe("peers 1 of 2");
	await b.verdict(["v:b-2", "drop", "long"], { by: "checker" });
	expect(b.idea("x").status).toBe("agent reading");
	await b.verdict(["v:b-2", "next", "8 of 10"]);
	expect(b.show()).toContain("8 of 10");
	expect(b.show().split("\n").indexOf("ideas: 4")).toBeGreaterThan(0);
});

test("a peer is blind to the whole idea until it files on one of its cases, in text, JSON, brief and section", async () => {
	const b = await bench("at-end", { peers: ["editor"] });
	await b.open();
	b.send("a-2", "x");
	b.send("b-2", "x");
	await b.verdict(["v:a-2", "drop", "loses a fact"]);
	const reads = () => {
		const shown = Experiment.show(b.context, "@exp", "editor");
		return [
			`${shown.text}${JSON.stringify(shown.data)}`,
			Experiment.brief(b.context, "v:b-2", "editor").text,
			Experiment.verdicts(b.context, "b-2", "editor").join("\n"),
		];
	};
	for (const read of reads()) {
		expect(read).not.toContain("loses a fact");
		expect(read).not.toContain("self-judged");
	}
	await b.verdict(["v:b-2", "keep", "terse"], { by: "editor" });
	for (const read of reads()) expect(read).toContain("loses a fact");
	expect(reads()[0]).not.toContain("self-judged");
	expect(b.show()).toContain("self-judged");
});

test("who judged, with a rubric: only blind or peer grades on every check the judge marks clear it", async () => {
	const b = await bench("at-end", { good: RUBRIC, peers: ["editor"] });
	await b.open();
	b.send("a-2", "x");
	await b.verdict(["v:a-2", "next", "8 of 10"]);
	const judged = () => b.idea("x").judged;
	const id = async (n: number) => {
		const read = Lab.blind(b.context as never, "v:a-2", undefined);
		return (read.data as { replies: { id: string }[] }).replies[n]?.id ?? "";
	};
	expect(judged()).toBe("self-judged");
	await b.grade("v:a-2/t:1", "agent", { check: "dates" });
	await b.grade(await id(0), "agent", { check: "dates" });
	expect(judged()).toBe("self-judged");
	// a script clears nothing the judge marks
	await b.grade("v:a-2/t:1", "words", { check: "length", source: "len@1" });
	expect(judged()).toBe("self-judged");
	// a name alone, or a source on a judge's check, proves nothing
	await b.grade(await id(0), "judge", { check: "dates" });
	expect(judged()).toBe("self-judged");
	await b.grade("v:a-2/t:1", "words", { check: "amounts", source: "amt@1" });
	expect(judged()).toBe("self-judged");
	await b.grade("v:a-2/t:2", "editor", { check: "amounts" });
	expect(judged()).toBeUndefined();

	const old = await bench("at-end", { good: RUBRIC });
	await old.open();
	old.send("a-2", "x");
	await old.verdict(["v:a-2", "next", "8 of 10"]);
	await old.grade("v:a-2/t:1", "somebody", { check: "dates" });
	expect(old.idea("x").judged).toBe("not judged blind");
	old.send("b-2", "y");
	await old.verdict(["v:b-2", "ask", "?"]);
	expect(old.idea("y").judged).toBeUndefined();
});

test("who judged, with a plain good: one blind, peer or scripted grade is enough", async () => {
	for (const [by, flags] of [
		["ids", { source: "ids@1" }],
		["editor", {}],
	] as const) {
		const b = await bench("at-end", { peers: ["editor"] });
		await b.open();
		b.send("a-2", "x");
		await b.verdict(["v:a-2", "drop", "no"]);
		await b.grade("v:a-2/t:1", by, flags);
		expect(b.idea("x").judged).toBeUndefined();
	}
});

test("counts start at the agreement and stop at the end; a check is the open experiment's; a regrade is said", async () => {
	const b = await bench("at-end", { good: RUBRIC, propose: true });
	await b.open();
	b.send("a");
	await b.grade("v:a/t:1", "judge-1", { check: "dates" });
	await b.experiment({ agreed: "go" });
	expect(b.show()).not.toContain("judge-1");
	await b.grade("v:a/t:1", "judge", { check: "dates" });
	await b.grade("v:a/t:1", "judge", { check: "dates" });
	await b.grade("v:a/t:2", "judge", { check: "dates" });
	await b.grade("v:a/t:2", "judge");
	const counts = b.detail().calls[0]?.rounds[0]?.grades;
	expect(counts).toEqual([
		{ by: "judge", check: "dates", pass: 2, graded: 2, regraded: 1 },
		{ by: "judge", pass: 1, graded: 1 },
	]);
	expect(b.show()).toContain(
		"grades: dates 2 pass / 2 graded (by judge, 1 judged again)",
	);
	const wrong = await b.grade("v:a/t:1", "judge", { check: "tone" });
	expect(wrong.exit).toBe(EXIT.refused);
	expect(wrong.text).toContain("one of dates, amounts, length");
	await experimentVerb(b.context, {
		verb: "experiment",
		args: [],
		flags: { end: true },
		folder: ".",
	});
	await b.grade("v:a/t:1", "late", { check: "dates" });
	expect(JSON.stringify(b.detail())).not.toContain('"late"');

	// the baseline reused under another experiment is graded on that one's checks
	await b.open("q2", [
		{ name: "tone", passes_when: "plain" },
		{ name: "facts", passes_when: "kept" },
	]);
	expect((await b.grade("v:a/t:1", "judge", { check: "tone" })).exit).toBe(0);
	expect((await b.grade("v:a/t:1", "judge", { check: "dates" })).exit).toBe(
		EXIT.refused,
	);
	// and the first keeps its own counts
	expect(b.detail("exp:1").calls[0]?.rounds[0]?.grades).toEqual(counts);
});

test("the rubric: criteria a judge grades and a script's checks, 2 to 5 of each, names their own; a plain good reads as before", async () => {
	const check = (name: string) => ({ name, passes_when: "p" });
	for (const good of [
		[check("a")],
		[check("a"), check("a")],
		[check("a"), check("b, c")],
		[check("a"), { name: "b", asks: " " }],
		[check("a"), { name: "b" }],
		[check("a"), { ...check("b"), by: "me" }],
		["a", "b", "c", "d", "e", "f"].map(check),
	])
		expect((await (await bench("at-end")).open("q", good)).text).toContain(
			"mandate refused: good: a sentence, or 2 or more of { name, asks }",
		);
	const b = await bench("at-end", { good: RUBRIC });
	expect((await b.open()).text).toContain(
		"  length: under 120 words (a script)",
	);
	expect(b.detail().mandate.good).toBe(
		"dates: every date kept; amounts: every amount kept; length: under 120 words",
	);
	// a project's own: a name of two words and one question, beside a script's check
	const own = await bench("at-end", {
		good: [
			{ name: "answers them", asks: "Does it meet what they said?" },
			...["a", "b", "c", "d"].map(check),
			{ name: "length", passes_when: "under 120 words", by: "script" },
		],
	});
	expect((await own.open()).text).toContain(
		"  answers them: Does it meet what they said? (the judge)",
	);
	const plain = await bench("at-end");
	expect((await plain.open()).text).toContain("good: g");
	expect(plain.detail().mandate.checks).toBeUndefined();
});

test("an old experiment, filed before any of this, reads as it was filed: 26 rounds, no grades, a next that speaks of waiting", async () => {
	const b = await bench("at-end");
	await b.open();
	// the shape of a real one: baselines, one idea over several labs, asks, rounds no verdict names
	const whys = [
		...Array(3).fill("name the period"),
		...Array(3).fill("one rule for every length"),
		..."abcdefghijklm".split("").map((each) => `idea ${each}`),
	] as string[];
	for (const lab of ["base", "other"]) b.send(lab);
	whys.forEach((why, at) => {
		b.send(`l${String.fromCharCode(97 + at)}-2`, why);
	});
	for (const lab of ["la", "ld", "lg", "lh", "li"])
		b.send(`${lab}-2`, undefined, { kind: "ask", tries: 1 });
	const file = (variant: string, kind: "next" | "drop", what: string) =>
		b.records.verdicts.add({
			experiment: 1,
			variant,
			kind,
			what,
			by: "agent",
			state: "held",
		});
	file("la-2", "next", "right on 8 of 8");
	file("lg-2", "drop", "loses a date on 4 of 10");
	file("lh-2", "next", "good on 9 of 10; waits for the person to choose");
	const detail = b.detail();
	expect(detail.roundCount).toBe(26);
	expect(detail.state).toBe("running");
	expect(exitOf(b.gate("z-2", "new"))).toBe(EXIT.done);
	const ideas = b.ideas();
	// 15 ideas; the two recorded calls sent unchanged are originals
	expect(ideas).toHaveLength(15);
	expect(originalsOf(detail)).toHaveLength(2);
	expect(b.idea("name the period")).toMatchObject({
		standing: "next",
		found: "right on 8 of 8",
		judged: "self-judged",
	});
	expect(b.idea("name the period").cases).toHaveLength(3);
	expect(b.idea("idea a")).toMatchObject({ standing: "dropped" });
	expect(b.idea("idea b")).toMatchObject({ standing: "next" });
	expect(b.idea("idea c")).toMatchObject({ status: "no verdict yet" });
	expect(
		ideas
			.filter((each) => each.standing === "baseline")
			.map((each) => each.judged),
	).toEqual([undefined, undefined]);
	expect(b.show()).not.toContain("waiting on the person");
});

test("an idea is one thing: the same edit with no reason is one idea, the recorded call sent unchanged never is", async () => {
	const b = await bench("at-end");
	await b.open();
	b.send("a", "x");
	b.send("a-2", undefined, { edit: "e1" });
	b.send("b-2", undefined, { edit: "e1" });
	b.send("c-2", undefined, { edit: "e2" });
	b.send("d-2"); // an old record: no edit, no why, an idea of its own
	b.send("e-2");
	const ideas = b.ideas();
	expect(
		ideas.map((each) => each.cases.map((one) => one.variant).sort()),
	).toEqual(
		expect.arrayContaining([["a-2", "b-2"], ["c-2"], ["d-2"], ["e-2"]]),
	);
	expect(ideas).toHaveLength(4);
	// rule 1, whatever its reason: the baseline is an original
	expect(originalsOf(b.detail()).map((each) => each.cases[0]?.variant)).toEqual(
		["a"],
	);
});

test("a verdict on one of two variants with the same edit settles both, and no peer files twice", async () => {
	const b = await bench("at-end", { peers: ["editor"] });
	await b.open();
	b.send("a-2", undefined, { edit: "e1" });
	b.send("b-2", undefined, { edit: "e1" });
	expect(
		Experiment.show(b.context, "@exp", undefined).next.filter((line) =>
			line.includes("--by editor"),
		),
	).toHaveLength(1);
	await b.verdict(["v:a-2", "drop", "long"]);
	const [idea] = b.ideas();
	expect(b.ideas()).toHaveLength(1);
	expect(idea?.standing).toBe("dropped");
});

test("an original whose verdict waits for the person comes first, before the ideas", async () => {
	const b = await bench("together");
	await b.open();
	b.send("a");
	b.send("b-2", "x");
	await b.verdict(["v:a", "keep", "as recorded"]);
	const lines = b.show().split("\n");
	const original = lines.findIndex((line) =>
		line.startsWith("original context:"),
	);
	expect(original).toBeGreaterThan(0);
	expect(original).toBeLessThan(lines.indexOf("ideas: 1"));
	expect(originalsOf(b.detail())[0]?.standing).toBe("your call");
});

test("the one original line says its marks as an idea's counts are said, over every original and grader; none graded, none said (F11)", async () => {
	const b = await bench("together", { good: RUBRIC });
	await b.open();
	b.send("a");
	b.send("c");
	const original = () =>
		b
			.show()
			.split("\n")
			.find((line) => line.startsWith("original context:"));
	expect(original()).toBe("original context: sent on 2 recorded calls");
	await b.grade("v:a/t:1", "judge-a", { check: "dates" });
	await b.grade("v:c/t:1", "judge-a", { check: "dates" });
	await b.grade("v:a/t:2", "judge-b", { check: "dates" });
	expect(original()).toBe(
		"original context: sent on 2 recorded calls · dates 2 pass / 2 graded (by judge-a); dates 1 pass / 1 graded (by judge-b)",
	);
});
