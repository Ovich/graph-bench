// What keeps luck out of a decision (the independent review of the statistics, 2026-12-14): how many answers a verdict takes,
// what each new comparison may read, a keep borne out on new answers before the next, and all of it said where one decides.
import { afterEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { numbersIn } from "../compare/compare-reads";
import { pairsPicked } from "../compare/judge-files";
import type { ComparisonRecord, PairRecord } from "../records";
import {
	comparedBench,
	filesOf,
	holds,
	judged,
	judgeFileRead,
	lineOf,
	RUBRIC,
	type Rule,
} from "./compare-bench";
import { labNames, type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
const made = async (...args: Parameters<typeof comparedBench>) => {
	const all = await comparedBench(...args);
	benches.push(all.bench);
	return all;
};
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

/** Never better or worse, whatever the lot: a tie on every pair. */
const even = (): Rule => () => "tie";
/** A comparison from its start to its answer. */
async function found(
	bench: TagBench,
	args: string[],
	rule: Rule,
	flags: Record<string, string | boolean> = {},
): Promise<VerbAnswer> {
	// the version targets every criterion: what keeps and confirms rest on (criterion-verdicts#D3)
	const [version = ""] = args;
	if (version !== "original")
		await bench.experimentVerb({
			version,
			targets: RUBRIC.map(({ name }) => name).join(","),
		});
	judged(await bench.compare(args, flags), rule);
	const { fresh: _, ...again } = flags;
	return bench.compare(args, again);
}
const readBy = (bench: TagBench, n: number) =>
	new Set(
		bench.context.records.comparisons
			.pairsOf(n)
			.flatMap(({ a, b }) => [a, b].map((each) => `${each.variant}/${each.n}`)),
	);
const shared = (one: Set<string>, other: Set<string>) =>
	[...one].filter((each) => other.has(each));
/** New answers of a version on every case, `-2` the first one sent; of the original with "". */
const drawAgain = async (bench: TagBench, count: number, ...of: string[]) => {
	for (const ending of of)
		for (let at = 0; at < count; at++)
			await bench.resend({ n: "3" }, [`v:c${at}x${ending}`]);
};
const keep = (bench: TagBench, version: string, agreed?: string) =>
	bench.decide(
		[version, "keep", "reads better"],
		agreed === undefined ? {} : { agreed },
	);

test("a keep on a comparison the version lost is the human's alone, and what it found stands beside it", async () => {
	const { bench, send } = await made(8);
	await send("shorter");
	await found(bench, ["v1"], holds("original"));
	const refused = await keep(bench, "v1");
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain(
		"compare:1 against the original, worse on a target or a guardrail (worse on clear 0 % (0–37), answers them 0 % (0–37)): only the human can keep it",
	);
	expect(refused.next).toEqual(["gbench show compare:1"]);
	const theirs = await keep(bench, "v1", "I like it");
	expect(theirs.exit).toBe(EXIT.done);
	expect(theirs.text).toContain("rests on the human");
	const drop = await bench.decide(["v1", "drop", "it lost"], { agreed: "go" });
	expect(drop.text).toContain(
		"rests on compare:1 against the original, worse on a target or a guardrail",
	);
});

test("one answer a case is a look, whatever is asked, and its replies are never judged again for a verdict", async () => {
	const { bench, send } = await made(7, { n: "1" });
	await send("shorter", "1");
	const look = await found(bench, ["v1"], holds("shorter"));
	expect(look.text).toContain("pilot, better on clear");
	expect(look.next).toEqual([
		"gbench resend --tag t --version original --n 3 --missing",
		"gbench resend --tag t --version v1 --n 3 --missing",
		"gbench compare v1",
		"gbench decide v1 continue '<reason>'",
		"gbench decide v1 drop '<reason>'",
	]);
	const again = await bench.compare(["v1"]);
	expect(again.exit).toBe(EXIT.refused);
	expect(again.text).toContain("compare:1, a pilot, has read them");
	expect(again.next).toEqual(look.next.slice(0, 3));
	for (const line of again.next.slice(0, 2))
		await bench.resend({
			tag: "t",
			n: "3",
			...(line.includes("original") ? { version: "original" } : {}),
		});
	const full = await found(bench, ["v1"], holds("shorter"));
	expect(full.text).toMatch(/vs the original \(baseline\)\nbetter on clear /);
	expect(shared(readBy(bench, 1), readBy(bench, 2))).toEqual([]);
});

test("a full comparison stands until --fresh, and the next says which came before and on how many cases", async () => {
	const { bench, send } = await made(14);
	await send("shorter");
	await found(bench, ["v1"], even());
	await drawAgain(bench, 6, "-2", "");
	const look = await found(bench, ["v1"], () => "tie", {
		pairs: "1",
		fresh: true,
	});
	expect(look.data).toMatchObject({ n: 2, kind: "look" });
	// a newer look does not open the first one's answers to another judge
	const same = await bench.compare(["v1"]);
	expect([filesOf(same), same.data]).toMatchObject([[], { n: 1 }]);
	const fresh = await found(bench, ["v1"], holds("shorter"), { fresh: true });
	expect(fresh.data).toMatchObject({
		n: 3,
		casesShared: 14,
		casesFresh: 6,
		earlier: [
			{ n: 1, found: "not certain" },
			{ n: 2, found: "leans neither way" },
		],
	});
	expect(fresh.text).toContain(
		"comparison 3 of these two: before it compare:1, compare:2",
	);
	// out of the cases it could read: the 14 shared hold 6 with answers no comparison before had read
	expect(fresh.text).toMatch(/\nbetter on clear .* {2}6 fresh cases\n/);
	const shown = await bench.show("exp:1");
	expect(shown.text).toMatch(
		/ {2}compare:3 {2}v1 vs original {2}better on clear .* {2}6 fresh cases/,
	);
	// recorded before the bench kept its fresh cases: worked out from what the comparisons before it read
	const { comparisons } = bench.context.records;
	const { freshCases, ...before } = comparisons.get(3)?.setup ?? {};
	expect(freshCases).toHaveLength(6);
	comparisons.pick(3, [], { setup: before as never });
	expect((await bench.show("compare:3")).text).toMatch(
		/\nbetter on clear .* {2}6 fresh cases\n/,
	);
});

test("what a comparison found is kept as it ends, the same as a read works out", async () => {
	const { bench, send } = await made(8);
	await send("shorter");
	await found(bench, ["v1"], holds("shorter"));
	await found(bench, ["v1"], holds("shorter"), { pairs: "1" });
	const { comparisons } = bench.context.records;
	for (const record of comparisons.of(1)) {
		const numbers = numbersIn(record, comparisons.pairsOf(record.id), [
			"clear",
			"answers them",
		]);
		expect(numbers?.evidence).toEqual(
			(record as ComparisonRecord).setup.evidence,
		);
		expect(numbers?.evidenceLine).toBe(
			(record as ComparisonRecord).setup.evidenceLine,
		);
	}
});

test("a pair picked twice, not the same: the first pick counts, and it is told", () => {
	const pair = {
		n: 1,
		blindId: "p-1",
		case: "c",
		a: { variant: "A", n: 1, text: "x" },
		b: { variant: "B", n: 1, text: "y" },
		first: "a",
		file: 1,
	} as PairRecord;
	const line = (pick: string) =>
		JSON.stringify({ pair: "p-1", criteria: { clear: { why: "", pick } } });
	const picked = (text: string, held = pair) =>
		pairsPicked(
			text,
			[held],
			[{ name: "clear", asks: "", grader: "pairwise" }],
		);
	expect(picked(`${line("A")}\n${line("A")}`)[0]?.twice).toBeUndefined();
	const [twice] = picked(`${line("A")}\n${line("B")}`);
	expect(twice).toMatchObject({
		criteria: { clear: { pick: "a" } },
		twice: true,
	});
	// the second one written after the first was read
	expect(
		picked(line("B"), { ...pair, criteria: { clear: { pick: "a" } } })[0],
	).toMatchObject({ criteria: { clear: { pick: "a" } }, twice: true });
});

test("a look is what go on rests on, before a script's count; the answer names the version, not a request of it", async () => {
	const { bench, send } = await made(6, {
		n: "1",
		good: [
			...RUBRIC,
			{ name: "short", passes_when: "under 9 words", grader: "script" },
		],
	});
	await send("shorter", "1");
	bench.context.records.grades.add({
		target: { kind: "try", variant: "c1x-2", n: 1 },
		check: "short",
		ok: true,
		why: "3 words",
		by: "words.ts",
		source: "words.ts@1",
	});
	await found(bench, ["v1"], holds("shorter"), { pairs: "1" });
	const went = await bench.decide(["v1", "go-on", "promising"]);
	expect(went.text).toMatch(
		/^v1 "shorter" continue: promising {2}.*rests on pilot compare:1 /,
	);
	// marks are read on demand, the versions stand first
	const shown = (await bench.show("exp:1")).text;
	expect(shown).not.toContain("1 pass / 1 graded");
	expect(shown.indexOf("versions, newest first:")).toBeLessThan(
		shown.indexOf("good:"),
	);
	expect(shown).toContain("checks of each case: gbench show exp:1 --all");
	expect((await bench.show("exp:1", { all: true })).text).toContain(
		"1 pass / 1 graded",
	);
});

test("answers from before the mandate: the refusal gives the line that draws the experiment's own cases under it; the old ones count too once it is", async () => {
	const bench = tagBench();
	benches.push(bench);
	for (const name of labNames(6)) await bench.lab(name, "day");
	await bench.resend({ tag: "day", n: "3" });
	await bench.experiment(50, "at-end", RUBRIC, { cases: "tag:day" });
	const refused = await bench.compare(["original", "original"]);
	expect(refused.next).toEqual(["gbench resend --tag day --n 3 --missing"]);
	const drawn = await bench.resend({ tag: "day", n: "3", missing: true });
	expect(drawn.text).toContain("sent: the original");
	// the stub answers the same to all: nothing for a judge to read, and all the answers are there
	expect((await bench.compare(["original", "original"])).data).toMatchObject({
		kind: "selfCheck",
		numbers: { cases: 6 },
	});
});

test("while a keep waits for new answers, what is sent leads to them", async () => {
	const { bench, send } = await made(6);
	await send("shorter");
	await found(bench, ["v1"], holds("shorter"));
	await bench.decide(["v1", "keep", "better"], { agreed: "yes" });
	const first = await bench.resend({ tag: "t", version: "v1", n: "3" });
	expect(first.next).toEqual(["gbench confirm v1 --samples 5"]);
	expect(first.text).toContain('sent: v1 "shorter"');
	const second = await bench.resend({ tag: "t", version: "original", n: "3" });
	expect(second.next).toEqual(["gbench confirm v1 --samples 5"]);
	const again = await found(bench, ["v1", "original"], holds("shorter"), {
		fresh: true,
	});
	expect(again.text).toContain(
		"comparison 2 of these two: before it compare:1",
	);
});

test("show lab: --diff after an import is the change it came with", async () => {
	const { bench, send } = await made(2, { n: "1" });
	await send("shorter", "1");
	const shown = await bench.show("lab:c0x", { diff: true });
	expect(shown.text).toContain("shorter");
	expect(shown.text).not.toContain("no change against the parent");
	expect((await bench.show("lab:c0x")).text).not.toContain("not sent yet");
});

// ── the second walk, 2026-12-14 ──────────────────────────────────────────

test("a confirmation drawn, or with its judges, is not drawn again: every send knows how far it is", async () => {
	const { bench, send } = await made(6);
	await send("shorter");
	await found(bench, ["v1"], holds("shorter"));
	await bench.decide(["v1", "keep", "better"], { agreed: "yes" });
	for (const version of ["v1", "original"])
		await bench.resend({ tag: "t", version, n: "3" });
	const out = await bench.compare(["v1", "original"], { fresh: true });
	// another version is written and sent meanwhile
	await bench.lab("c0x", "t", "what is asked", "kinder");
	const sent = await bench.resend({ n: "1", why: "kinder" }, ["c0x"]);
	expect(sent.exit).toBe(EXIT.done);
	const tagged = await bench.resend({ tag: "t", n: "1" });
	expect(tagged.next).toEqual(["gbench compare v1 original"]);
	expect((await bench.show("exp:1")).text).toContain(
		"The check, compare:2 on fresh samples, is with its judges.",
	);
	judged(out, holds("shorter"));
	await bench.compare(["v1", "original"]);
	expect((await bench.resend({ tag: "t", n: "1" })).next).toEqual([
		"gbench show tag:t",
	]);
});

test("each criterion says its own: better on one, the same on another; a look near even is the same", async () => {
	const { bench, send } = await made(12, { n: "2" });
	await send("shorter", "2");
	await bench.experimentVerb({ version: "v1", targets: "clear" });
	for (const path of filesOf(await bench.compare(["v1"]))) {
		const { picks, pairs } = judgeFileRead(path);
		writeFileSync(
			picks,
			pairs
				.map((pair) => {
					const line = JSON.parse(lineOf(pair, holds("shorter")));
					line.criteria["answers them"].pick = "tie";
					return JSON.stringify(line);
				})
				.join("\n"),
		);
	}
	const said = (await bench.compare(["v1"])).text.split("\n");
	expect(said[1]).toBe("better on clear 100 % (74–100) · same on answers them");
	// what the agent sends the human, whole
	expect(said.slice(said.indexOf("for the human, as it stands:") + 1)).toEqual([
		"exp:1 · keep v1?",
		"v1 vs original (baseline)   better on clear 100 % (74–100) · same on answers them",
		expect.stringMatching(
			/^ {2}clear {9}100 % \(95 % CI 74–100\) {2}12 W · 0 T · 0 L on 12 cases · pairwise$/,
		),
		expect.stringMatching(
			/^ {2}answers them {2}50 % .*0 W · 12 T · 0 L on 12 cases · pairwise$/,
		),
		"change        shorter",
		expect.stringMatching(/^unconfirmed {3}fresh samples of both/),
		"1 of 1 version compared · compare:1",
	]);
	expect(said.join("\n")).not.toMatch(/winner|improved|inconclusive/i);
	// 7 picks of 12 for it
	await send("kinder", "2");
	const look = await bench.compare(["v2"], { pairs: "1" });
	expect(look.text).toContain("reads this pilot, once its judge is done");
	let at = 0;
	judged(look, (one, two) => holds(at++ < 7 ? "kinder" : "original")(one, two));
	const near = await bench.compare(["v2"], { pairs: "1" });
	expect(near.text).toContain("pilot, same on clear, answers them");
	expect(near.data).toMatchObject({
		numbers: { evidence: [{ winRate: 7 / 12 }, { winRate: 7 / 12 }] },
	});
});

test("go on draws more of that version; the end names versions, and what was never judged", async () => {
	const { bench, send } = await made(6, { n: "1" });
	await send("shorter", "1");
	await found(bench, ["v1"], holds("shorter"), { pairs: "1" });
	const went = await bench.decide(["v1", "go-on", "promising"]);
	expect(went.next[0]).toBe(
		"gbench resend --tag t --version v1 --n 3 --missing",
	);
	await bench.resend({ tag: "t", version: "v1", n: "3", missing: true });
	await bench.resend({ tag: "t", version: "original", n: "3", missing: true });
	await bench.compare(["v1"]);
	await bench.decide(["v1", "keep", "I like it"], { agreed: "keep it" });
	const { text } = await bench.experimentVerb({ end: true });
	expect(text).toContain('kept: v1 "shorter"');
	expect(text).toContain("never judged: compare:2");
	expect(text).toContain("on v1's keep");
});

test("an estimate is what such answers cost so far, the most it can cost beside it; a proposed mandate says whose yes is missing", async () => {
	const bench = tagBench();
	benches.push(bench);
	for (const name of labNames(6)) await bench.lab(name, "t");
	const first = await bench.resend({ tag: "t", n: "1", dry: true });
	expect(first.text).toMatch(/budget; \$[\d.]+ at most/);
	await bench.resend({ tag: "t", n: "1" });
	const open = await bench.experimentVerb({});
	expect(open.exit).toBe(EXIT.refused);
	await bench.experiment(50, "at-end", RUBRIC);
	const { text } = await bench.resend({ tag: "t", n: "3", dry: true });
	const [, about = 0, most = 0] =
		/about \$([\d.]+) as the samples so far, \$([\d.]+) at most/.exec(text) ??
		[];
	expect(Number(about)).toBeGreaterThan(0);
	expect(Number(about)).toBeLessThan(Number(most) / 3);
});

test("the block for the human asks only where a keep is theirs to say: a loss, another rival and a pilot ask nothing", async () => {
	const { bench, send } = await made(6);
	await send("shorter");
	await send("kinder");
	const lost = (await found(bench, ["v1"], holds("original"))).text;
	expect(lost).toContain(
		"for the human, as it stands:\nexp:1\nv1 vs original (baseline)   worse on clear",
	);
	expect(lost).not.toContain("unconfirmed ");
	const rival = (await found(bench, ["v2", "v1"], holds("kinder"))).text;
	expect(rival).toContain(
		"for the human, as it stands:\nexp:1\nv2 vs v1   better on clear",
	);
	const pilot = await found(bench, ["v2"], holds("kinder"), { pairs: "1" });
	expect(pilot.text).not.toContain("for the human");
});

test("--why over 60 characters is taken, and told; one within them is not", async () => {
	const { bench } = await made(1);
	const long =
		"the dates of the report stand in a list, one line for each stop";
	await bench.lab("c0x", "t", "what is asked", "list");
	const sent = await bench.resend({ n: "1", why: long }, ["c0x"]);
	expect(sent.exit).toBe(EXIT.done);
	expect(sent.text).toContain(
		`--why: ${long.length} characters; over 60 the page shows it whole only on hover`,
	);
	await bench.lab("c0x", "t", "what is asked", "table");
	const short = await bench.resend({ n: "1", why: "dates as table" }, ["c0x"]);
	expect(short.text).not.toContain("characters;");
});

// ── replies no reader sees ──

/** Every sample of both as its reader sees it; the first of one case each are left out on one side. */
const repliesOf = (_bench: TagBench, cases: string[], gone: number) =>
	cases
		.flatMap((of, at) =>
			[of, `${of}-2`].flatMap((variant) =>
				[1, 2].map((n) =>
					JSON.stringify(
						variant.endsWith("-2") && at < gone && n === 1
							? { reply: `v:${variant}/t:${n}`, leftOut: "tool call alone" }
							: {
									reply: `v:${variant}/t:${n}`,
									text: variant.endsWith("-2") ? "shorter" : "original",
								},
					),
				),
			),
		)
		.join("\n");

test("--replies may leave a sample out: its pair goes, and it is said beside the verdict; over 1 in 10 of a side there is none", async () => {
	for (const [gone, caveat] of [
		[2, undefined],
		[3, "samples left out"],
	] as const) {
		const { bench, cases, send } = await made(11, { n: "2" });
		await send("shorter", "2");
		const flags = { replies: "shown.jsonl" };
		const text = repliesOf(bench, cases, gone);
		judged(await bench.compare(["v1"], flags, text), holds("shorter"));
		const said = await bench.compare(["v1"]);
		const line = `left out: ${gone} of v1 "shorter", 0 of the original: tool call alone`;
		// under the verdict, before the diff
		const lines = said.text.split("\n");
		expect(lines.indexOf(line)).toBeGreaterThan(0);
		expect(lines.indexOf(line)).toBeLessThan(
			lines.findIndex((each) => each.startsWith("diff,")),
		);
		expect(said.data).toMatchObject({
			leftOut: { a: gone, b: 0, why: ["tool call alone"] },
			failed: { a: 0, b: 0 },
			numbers: { evidence: [{ cases: 11 }, { cases: 11 }] },
		});
		expect((said.data as { numbers: { caveat?: string } }).numbers.caveat).toBe(
			caveat,
		);
		expect((await bench.show("exp:1")).text).toMatch(
			new RegExp(`compare:\\d+ {2}v1 vs original .* ${gone} left out`),
		);
		if (!caveat) continue;
		expect(said.text).toContain("too many samples of one side were left out");
		// judged again by a later rubric, they are still left out
		expect(said.data).toMatchObject({
			numbers: { caveat: "samples left out" },
		});
	}
});

test("a line that leaves out says why; a sample with no line is refused as before; all left out is no comparison", async () => {
	const { bench, cases, send } = await made(6, { n: "2" });
	await send("shorter", "2");
	const give = (text: string) =>
		bench.compare(["v1"], { replies: "shown.jsonl" }, text);
	const lines = repliesOf(bench, cases, 1).split("\n");
	expect((await give(lines.slice(1).join("\n"))).text).toContain(
		"--replies lacks 1 line: ",
	);
	const unsaid = lines.join("\n").replace("tool call alone", "");
	expect((await give(unsaid)).text).toContain('is no {"reply"');
	const none = lines
		.map((line) => JSON.parse(line) as { reply: string })
		.map(({ reply }) => JSON.stringify({ reply, leftOut: "no reader" }));
	const refused = await give(none.join("\n"));
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain("--replies leaves out every pair");
});
