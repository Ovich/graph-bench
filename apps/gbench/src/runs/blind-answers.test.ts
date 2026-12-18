// The blind view and the grades filed on its neutral ids (ideas-and-judge#1265): nothing names a version, as many
// replies of each, every grade on its own try; and a re-imported variant takes the `why` of its first send, the gate
// passed. The sends go to a closed loopback port: no model call.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Experiment, experimentVerb } from "../experiment";
import { labVerb, resendVerb } from "../lab";
import { Records } from "../records";
import { RECORDED } from "../records/recorded-fixture";
import { gradeVerb } from "./grade-verb";
import { ratesVerb } from "./rates-verb";
import { showVerb } from "./run-show";

const SECRETS = ["cand", "old", "shorter", "claude-", "usage", "0.07", "v:"];

function bench() {
	const home = mkdtempSync(join(tmpdir(), "gbench-blind-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let now = Date.parse("2026-12-12T10:00:00Z");
	const clock = () => {
		now += 1000;
		return new Date(now);
	};
	const records = Records.open(folder, { home, clock });
	// the experiment's cases: a lab recorded before it opens
	records.labs.create({
		name: "w",
		source: RECORDED,
		folder: join(folder, "w"),
	});
	const context = { folder, clock, authHeader: undefined, records } as never;
	const run = (
		verb: (context: never, request: never) => unknown,
		args: string[],
		flags: Record<string, string | boolean> = {},
		inputText?: string,
	) =>
		verb(context, {
			args,
			flags,
			folder,
			inputText,
			send: { apiKey: "stub-not-a-key", baseUrl: "http://127.0.0.1:9" },
		} as never) as Promise<{
			text: string;
			exit: number;
			next: string[];
			address: string;
			data: unknown;
		}>;
	const open = (involve: string, good: unknown = "keeps every fact") =>
		run(
			experimentVerb as never,
			["q"],
			{ agreed: "go" },
			JSON.stringify({
				good,
				read: ["response.text"],
				cases: "w",
				self_check: false,
				budget: 5,
				involve,
			}),
		);
	return { context, records, folder, run, open };
}

type Bench = ReturnType<typeof bench>;

/** Lab `old` with its baseline, answered before any experiment, and `cand`, a change of it, sent under one. */
async function twoVersions(b: Bench, good?: unknown) {
	b.records.labs.create({
		name: "old",
		source: RECORDED,
		folder: join(b.folder, "old"),
	});
	const add = (
		variant: string,
		tries: number,
		experiment?: number,
		status: "answered" | "sending" | "failed" = "answered",
	) => {
		const before = b.records.tries.lastTryNumberOf(variant);
		for (let n = 1; n <= tries; n++)
			b.records.tries.add({
				variant,
				round: b.records.tries.lastRoundOf(variant) + (n === 1 ? 1 : 0),
				n: before + n,
				kind: "try",
				status,
				cost: 0.07,
				sentMs: 1,
				usage: { input_tokens: 9 },
				response: {
					model: "claude-haiku-5-5",
					usage: { input_tokens: 9 },
					content: [
						{ type: "thinking", thinking: "cand thoughts" },
						{
							type: "text",
							text: `{"answer":"${variant.length}${before + n}"}`,
						},
					],
				},
				...(experiment === undefined ? {} : { experiment }),
			});
	};
	b.records.variants.add({
		name: "old",
		lab: "old",
		snapshot: "s",
		changes: [],
	});
	b.records.variants.add({
		name: "cand",
		lab: "old",
		parent: "old",
		snapshot: "t",
		changes: [],
		why: "shorter",
	});
	add("old", 3);
	await b.open("at-end", good);
	add("cand", 5, 1);
	add("cand", 1, 1, "sending");
	add("cand", 1, 1, "failed");
	return add;
}

const blind = (b: Bench, flags = {}) =>
	b.run(showVerb as never, ["v:cand"], {
		blind: true,
		with: "v:old",
		...flags,
	});

test("a blind read: as many of each version, mixed, the lowest ids kept, and nothing that tells them apart", async () => {
	const b = bench();
	await twoVersions(b);
	const read = await blind(b);
	expect(read.exit).toBe(EXIT.done);
	const whole = JSON.stringify(read);
	for (const secret of SECRETS) expect(whole).not.toContain(secret);
	expect(read.text).toContain("good: keeps every fact");
	expect(read.text).toContain("6 replies, mixed; 2 more left out");
	const { replies } = read.data as { replies: { id: string; text: string }[] };
	expect(replies).toHaveLength(6);
	expect(replies.map((each) => each.id)).toEqual(
		[...replies].map((each) => each.id).sort(),
	);
	// 3 of each, the thinking and the JSON's shape apart
	const ofOld = replies.filter((each) => each.text.includes('"3'));
	expect(ofOld).toHaveLength(3);
	expect((await blind(b)).text).toBe(read.text);
	// a long read is never cut, nor given a next: the file is the judge's
	expect(read.next).toEqual([]);
});

test("--answers and --blind show the whole answer: the text, then each tool call's name and input, in the reply's order", async () => {
	const b = bench();
	const add = await twoVersions(b);
	b.records.variants.add({
		name: "tools",
		lab: "old",
		snapshot: "u",
		changes: [],
	});
	add("tools", 4, 1);
	const text = (words: string) => ({ type: "text", text: words });
	const call = (name: string) => ({
		type: "tool_use",
		id: `toolu_${name}`,
		name,
		input: { to: name },
	});
	const replies: [object[], string][] = [
		[[text("only words"), text("two blocks")], "only words\ntwo blocks"],
		[
			[call("write")],
			'[tool_use {"type":"tool_use","name":"write","input":{"to":"write"}}]',
		],
		[
			[text("First."), call("write"), text("Then."), call("read")],
			'First.\n[tool_use {"type":"tool_use","name":"write","input":{"to":"write"}}]\nThen.\n[tool_use {"type":"tool_use","name":"read","input":{"to":"read"}}]',
		],
		[
			[text('{"a":1}'), call("write")],
			'{\n  "a": 1\n}\n[tool_use {"type":"tool_use","name":"write","input":{"to":"write"}}]',
		],
	];
	for (const [i, [content]] of replies.entries())
		b.records.tries.update(
			{ variant: "tools", round: 1, n: i + 1 },
			{
				status: "answered",
				response: {
					model: "claude-haiku-5-5",
					stop_reason: "tool_use",
					content: [{ type: "thinking", thinking: "cand" }, ...content],
				},
			},
		);
	const wanted = replies.map(([, whole]) => whole);
	const answers = await b.run(showVerb as never, ["v:tools"], {
		answers: true,
	});
	const { sides } = answers.data as {
		sides: { tries: { text: string }[] }[];
	};
	expect(sides[0]?.tries.map((each) => each.text)).toEqual(wanted);
	const read = await b.run(showVerb as never, ["v:tools"], { blind: true });
	const shown = (read.data as { replies: { text: string }[] }).replies;
	expect(shown.map((each) => each.text).sort()).toEqual([...wanted].sort());
	for (const out of [answers, read])
		expect(out.text).toContain('[tool_use {"type":"tool_use","name":"read"');
	for (const secret of [...SECRETS, "toolu_", "stop_reason", "thinking"])
		expect(JSON.stringify(read)).not.toContain(secret);
	// --group reads the text, a tool call only where there is no text
	const grouped = await b.run(showVerb as never, ["v:tools"], {
		answers: true,
		group: "write",
	});
	expect(grouped.text).toContain("write ×1  t:2");
	expect(grouped.text).toContain("(none) ×3");
});

test("an experiment's answer says per round what its tries came to, with no reply but one-word ones; a search of the replies names their variants", async () => {
	const b = bench();
	const add = await twoVersions(b);
	for (const name of ["short", "long"])
		b.records.variants.add({
			name,
			lab: "old",
			snapshot: name,
			changes: [],
			why: name,
		});
	add("short", 3, 1);
	add("long", 2, 1);
	const reply = (variant: string, n: number, text: string, tokens: number) =>
		b.records.tries.update(
			{ variant, round: 1, n },
			{
				status: "answered",
				usage: { input_tokens: 9, output_tokens: tokens },
				response: { content: [{ type: "text", text }] },
			},
		);
	reply("short", 1, "yes", 1);
	reply("short", 2, "no", 1);
	reply("short", 3, "yes", 1);
	reply("long", 1, 'Ten years of "Work".', 40);
	b.records.tries.update(
		{ variant: "long", round: 1, n: 2 },
		{ status: "failed", error: "529", usage: undefined, response: undefined },
	);
	for (const [n, by, ok] of [
		[1, "judge-a", false],
		[1, "judge-b", false],
		[2, "judge-a", true],
	] as const)
		b.records.grades.add({
			target: { kind: "try", variant: "short", n },
			ok,
			why: "w",
			by,
			check: "facts",
		});
	const rounds = Experiment.detail(b.context, "exp:1")?.calls.flatMap(
		(call) => call.rounds,
	);
	const short = rounds?.find((round) => round.variant === "short");
	expect(short).toMatchObject({
		out: [1, 1, 1],
		words: [
			["yes", 2],
			["no", 1],
		],
		// one try, whoever did not pass it
		notPassed: [["facts", 1]],
	});
	expect(short).not.toHaveProperty("failed");
	const long = rounds?.find((round) => round.variant === "long");
	expect(long).toMatchObject({ failed: 1 });
	expect(long).not.toHaveProperty("words");
	expect(JSON.stringify(rounds)).not.toContain("Ten years");
	expect(Experiment.found(b.context, "1", 'of "work"')).toEqual([
		{ variant: "long", replies: 1 },
	]);
	expect(Experiment.found(b.context, "9", "x")).toBeUndefined();
	// the CLI's answer carries the same, and a peer's not the marks
	const shown = (by?: string) =>
		b.run(showVerb as never, ["exp:1"], by ? { by } : {});
	expect(JSON.stringify((await shown()).data)).toContain('"notPassed"');
	expect(JSON.stringify((await shown("peer")).data)).not.toContain(
		'"notPassed"',
	);
});

test("a blind read is refused with one version, an unanswered one, none in an experiment, or another lens", async () => {
	const b = bench();
	const add = await twoVersions(b);
	expect((await blind(b, { with: "v:cand" })).exit).toBe(EXIT.refused);
	expect((await blind(b, { with: "v:nope" })).exit).toBe(EXIT.refused);
	expect((await blind(b, { answers: true })).exit).toBe(EXIT.refused);
	b.records.variants.add({
		name: "empty",
		lab: "old",
		snapshot: "u",
		changes: [],
	});
	add("empty", 1, 1, "sending");
	expect((await blind(b, { with: "v:empty" })).text).toContain(
		"no answered try",
	);
	// alone, a baseline is marked to try the rubric out
	const alone = await b.run(showVerb as never, ["v:old"], { blind: true });
	expect((alone.data as { replies: unknown[] }).replies).toHaveLength(3);
	const none = bench();
	none.records.labs.create({
		name: "x",
		source: RECORDED,
		folder: "x",
	});
	none.records.variants.add({
		name: "x",
		lab: "x",
		snapshot: "s",
		changes: [],
	});
	expect(
		(await none.run(showVerb as never, ["v:x"], { blind: true })).text,
	).toContain("is in no experiment");
});

test("a judge's marks filed as returned land on their tries, blind, and the answer names no version", async () => {
	const b = bench();
	await twoVersions(b, [
		{ name: "facts", passes_when: "kept" },
		{ name: "tone", passes_when: "plain" },
		{ name: "length", passes_when: "short", grader: "script" },
	]);
	const read = await blind(b);
	expect(read.text).toContain("facts: kept\ntone: plain\n");
	expect(read.text).not.toContain("length");
	const { replies } = read.data as { replies: { id: string; text: string }[] };
	const marks = replies.map((each, at) =>
		JSON.stringify({
			target: each.id,
			check: "facts",
			grade: at % 2 ? "fail" : "pass",
			why: `${each.text.length}`,
		}),
	);
	const filed = await b.run(
		gradeVerb as never,
		[],
		{ by: "judge", source: "graph-bench:judge@0.1.12" },
		[...marks, '{"target":"r-00000000","grade":"pass","why":"x"}'].join("\n"),
	);
	expect(filed.text).toContain("graded 6: 3 pass, 3 fail (by judge)");
	expect(filed.text).toContain("no reply r-00000000");
	expect(filed.next).toEqual(["gbench show exp:1"]);
	for (const secret of ["cand", "old", "v:"])
		expect(JSON.stringify(filed)).not.toContain(secret);
	const stored = ["old", "cand"].flatMap((variant) =>
		b.records.grades.list({ variant }),
	);
	expect(stored).toHaveLength(6);
	for (const grade of stored) {
		expect(grade).toMatchObject({
			by: "judge",
			check: "facts",
			blind: true,
			source: "graph-bench:judge@0.1.12",
		});
		const at = replies.findIndex((each, i) => {
			const { variant, n } = grade.target as { variant: string; n: number };
			return each.text.includes(`"${variant.length}${n}"`) && i >= 0;
		});
		expect(grade.ok).toBe(at % 2 === 0);
	}
	const detail = Experiment.detail(b.context, "exp:1");
	expect(detail?.calls[0]?.rounds[0]?.grades).toEqual([
		{
			by: "judge",
			check: "facts",
			pass: expect.any(Number),
			graded: 3,
		},
	]);
});

test("rates --tag counts overall grades only: a check's marks never count a try twice", async () => {
	const b = bench();
	await imported(b, "one", "first");
	b.records.variants.add({
		name: "one",
		lab: "one",
		snapshot: "s",
		changes: [],
	});
	await b.open("at-end", [
		{ name: "facts", passes_when: "kept" },
		{ name: "tone", passes_when: "plain" },
	]);
	b.records.tries.add({
		variant: "one",
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
		sentMs: 1,
		experiment: 1,
	});
	const grade = (verdict: string, check?: string) =>
		b.run(gradeVerb as never, ["v:one/t:1", verdict], {
			why: "w",
			by: "ids",
			...(check ? { check } : {}),
		});
	await grade("fail", "facts");
	await grade("fail", "tone");
	await grade("pass");
	const rates = await b.run(ratesVerb as never, [], { tag: "t" });
	expect(rates.text).toContain("1 pass / 1 graded");
});

const body = (user: string) =>
	JSON.stringify({
		model: "claude-haiku-5-5",
		max_tokens: 40,
		messages: [{ role: "user", content: [{ type: "text", text: user }] }],
	});

const imported = (b: Bench, lab: string, text: string) =>
	b.run(
		labVerb as never,
		[],
		{ "from-request": `${lab}.json`, as: lab, tag: "t" },
		body(text),
	);

test("a re-import takes the why of its first send, once the gate let it go; a why given with a send is never replaced", async () => {
	const b = bench();
	for (const lab of ["one", "two"]) {
		await imported(b, lab, "first");
		await imported(b, lab, "second");
	}
	const whyOf = (name: string) => b.records.variants.get(name)?.why;
	expect(whyOf("one-2")).toBe("imported one.json");
	const resend = (args: string[], flags = {}) =>
		b.run(resendVerb as never, args, { n: "1", why: "shorter", ...flags });
	// no experiment: refused, and nothing written
	expect((await resend(["one"])).exit).toBe(EXIT.refused);
	expect(whyOf("one-2")).toBe("imported one.json");
	await b.open("together");
	await resend([], { tag: "t" });
	expect([whyOf("one-2"), whyOf("two-2")]).toEqual(["shorter", "shorter"]);
	await resend(["one"], { why: "other words" });
	expect(whyOf("one-2")).toBe("shorter");
	// one idea, its two cases, none of them a baseline
	const ideas = (
		Experiment.show(b.context, "@exp", undefined).data as {
			ideas: { why?: string; cases: { variant: string }[] }[];
		}
	).ideas;
	expect(ideas).toHaveLength(1);
	expect(ideas[0]?.cases).toHaveLength(2);
});

test("a tagged batch with no why: one edit on two labs is one idea and goes; two edits are two ideas, refused whole under together, nothing sent", async () => {
	const same = bench();
	for (const lab of ["one", "two"]) {
		await imported(same, lab, "first");
		await imported(same, lab, "second");
	}
	await same.open("together");
	const goes = await same.run(resendVerb as never, [], { n: "1", tag: "t" });
	expect(goes.exit).not.toBe(EXIT.refused);
	expect(same.records.tries.ofExperiment(1)).toHaveLength(2);
	const b = bench();
	for (const [lab, text] of [
		["one", "second"],
		["two", "third"],
	] as const) {
		await imported(b, lab, "first");
		await imported(b, lab, text);
	}
	await b.open("together");
	const sent = await b.run(resendVerb as never, [], { n: "1", tag: "t" });
	expect(sent.exit).toBe(EXIT.refused);
	expect(sent.text).toContain("2 ideas in one batch");
	expect(b.records.tries.ofExperiment(1)).toEqual([]);
});
