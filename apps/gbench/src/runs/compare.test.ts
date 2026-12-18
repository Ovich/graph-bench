// `gbench compare` from the line typed to the verdict, judges standing in for agents: they read their file's text alone.
import { afterEach, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { comparisonDetail } from "../compare/compare-reads";
import {
	comparedBench,
	filesOf,
	holds,
	judged,
	judgeFileRead,
	lineOf,
	RUBRIC,
} from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
const made = async (...args: Parameters<typeof comparedBench>) => {
	const all = await comparedBench(...args);
	benches.push(all.bench);
	return all;
};
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
const detailOf = (bench: TagBench, n: number) => {
	const detail = comparisonDetail(bench.context as never, n);
	if (!detail) throw new Error(`no compare:${n}`);
	return detail;
};
type Numbers = NonNullable<ReturnType<typeof detailOf>["numbers"]>;
const numbersIn = (answer: VerbAnswer) =>
	(answer.data as { numbers: Numbers }).numbers;

test("one line: it writes the files, waits for the judges, then gives the verdict and the decision that follows", async () => {
	const { bench, cases, send } = await made(8);
	await send("shorter");
	const first = await bench.compare(["v:c0x-2"]);
	expect(first.exit).toBe(EXIT.done);
	const files = filesOf(first);
	// 8 cases, 3 pairs each: a file never holds a case twice
	expect(files).toHaveLength(3);
	expect(first.next).toEqual(["gbench compare v1 original"]);
	const waiting = await bench.compare(["v:c0x-2"]);
	expect(waiting.exit).toBe(EXIT.stillRunning);
	expect(filesOf(waiting)).toEqual(files);
	// one judge of three
	const [one = ""] = files;
	const seen = judgeFileRead(one);
	writeFileSync(
		seen.picks,
		seen.pairs.map((pair) => lineOf(pair, holds("shorter"))).join("\n"),
	);
	const two = await bench.compare(["v:c0x-2"]);
	expect(two.exit).toBe(EXIT.stillRunning);
	expect(two.data).toMatchObject({
		judges: { count: 1, of: 3 },
		lastPickAt: expect.any(String),
	});
	expect(filesOf(two)).toEqual(files.slice(1));
	judged(two, holds("shorter"));
	const done = await bench.compare(["v:c0x-2"]);
	expect(done.exit).toBe(EXIT.done);
	expect(done.data).not.toHaveProperty("lastPickAt");
	expect(done.text).toMatch(
		/^compare:1 {2}v1 "shorter" vs the original \(baseline\)\nbetter on clear 100 % \(63–100\), answers them 100 % \(63–100\)\n/,
	);
	expect(done.text).not.toMatch(/winner|improved|inconclusive/i);
	// no targets named: naming them comes first, never guessed
	expect(done.next).toEqual([
		"gbench experiment --version v1 --targets '<criterion>,<criterion>'",
		"gbench decide v1 drop '<reason>'",
		"gbench decide v1 continue '<reason>'",
	]);
	expect(numbersIn(done)).toMatchObject({
		cases: 8,
		pairs: { noPick: 0 },
		second: { count: 24, of: 48 },
	});
	expect(numbersIn(done)).not.toHaveProperty("verdict");
	// again: the same answer, nothing asked of anyone
	expect((await bench.compare(["v:c0x-2", "original"])).text).toBe(done.text);
	expect((await bench.compare(["original", "v:c0x-2"])).text).toBe(done.text);
	const detail = detailOf(bench, 1);
	expect(detail.pairs).toHaveLength(24);
	expect(new Set(detail.pairs.map((pair) => pair.case))).toEqual(
		new Set(cases),
	);
	expect(detail.pairs[0]).toMatchObject({
		nth: 1,
		of: 3,
		criteria: { clear: { pick: "a" } },
		a: { words: 3 },
	});
});

test("a judge's file: told the scale and the rubric, the facts, two replies, and nothing that names a side", async () => {
	const { bench, send } = await made(6, {
		good: [
			...RUBRIC,
			{ name: "length", passes_when: "under 9 words", grader: "script" },
		],
	});
	await send("shorter");
	const files = filesOf(await bench.compare(["v:c0x-2"]));
	const text = files.map((path) => readFileSync(path, "utf8")).join("\n");
	expect(text).toContain('Then pick: "A", "B", or "tie"');
	expect(text).toContain("Never say which reply is better as a whole");
	expect(text).toContain("  answers them: Does it meet what was asked?");
	expect(text).not.toContain("under 9 words");
	// no variant, version, case or comparison by name; the words of the version stand in no request shown
	for (const hint of ["v:", "c0x-2", "the original", "compare:", "case c0x"])
		expect(text.replace(/compare-\d+/g, "")).not.toContain(hint);
	expect(text).not.toMatch(/\bv\d+\b/);
	const { pairs } = judgeFileRead(files[0] as string);
	expect(pairs[0]?.facts).toContain("what is asked");
	// the system prompt is what changed: it is kept from the judge
	expect(pairs.every(({ facts }) => !facts.includes("shorter"))).toBe(true);
});

test("the lot: each side first as often as the other, in each file and over all, and no case twice in a file", async () => {
	const { bench, send } = await made(7);
	await send("shorter");
	for (const path of filesOf(await bench.compare(["v:c0x-2"]))) {
		const { pairs } = judgeFileRead(path);
		const first = pairs.filter(({ replies }) =>
			replies[0].includes("shorter"),
		).length;
		expect(Math.abs(first - (pairs.length - first))).toBe(1);
		expect(
			new Set(pairs.map(({ facts }) => /c\dx/.exec(facts)?.[0])).size,
		).toBe(pairs.length);
	}
	const record = bench.context.records.comparisons.pairsOf(1);
	const first = record.filter((pair) => pair.first === "a").length;
	expect(Math.abs(first - (record.length - first))).toBeLessThanOrEqual(1);
});

test("a look: every case drawn, no verdict, the side it leans to; then a full comparison reads other answers first", async () => {
	const { bench, send } = await made(26, { n: "2" });
	await send("shorter");
	const look = await bench.compare(["v:c0x-2"], { pairs: "1" });
	// 26 cases, more than one file holds: every file kept, no case dropped (exp:20's compare:20 judged 5 of 10)
	const paths = filesOf(look);
	expect(paths.length).toBe(2);
	expect(
		paths.reduce((sum, path) => sum + judgeFileRead(path).pairs.length, 0),
	).toBe(26);
	judged(look, holds("shorter"));
	const said = await bench.compare(["v:c0x-2"], { pairs: "1" });
	expect(said.text).toContain("pilot, better on clear");
	expect(numbersIn(said)).not.toHaveProperty("verdict");
	// the whole comparison is for a keep: a look leads to a decision
	expect(said.next).toEqual([
		"gbench decide v1 continue '<reason>'",
		"gbench decide v1 drop '<reason>'",
	]);
	const full = await bench.compare(["v:c0x-2"], { pairs: "1" });
	expect(full.text).toBe(said.text);
	await bench.compare(["v:c0x-2"], { pairs: "2" });
	const { comparisons } = bench.context.records;
	const seen = new Set(
		comparisons.pairsOf(1).map((pair) => `${pair.a.variant}/${pair.a.n}`),
	);
	const once = comparisons
		.pairsOf(2)
		.slice(0, 1)
		.map((pair) => `${pair.a.variant}/${pair.a.n}`);
	expect(once.some((each) => seen.has(each))).toBe(false);
});

test("broken and missing lines go once to a fresh judge, under new ids; then they are left out, never a tie", async () => {
	const { bench, send } = await made(8, { n: "1" });
	await send("shorter", "1");
	const first = await bench.compare(["v:c0x-2"], { pairs: "2" });
	const [path = ""] = filesOf(first);
	const { picks, pairs } = judgeFileRead(path);
	const lines = pairs.map((pair) => lineOf(pair, holds("shorter")));
	const broken = JSON.parse(lines[1] as string);
	broken.criteria.clear.pick = "C";
	writeFileSync(
		picks,
		["```", "not json", JSON.stringify(broken), ...lines.slice(2), "```"].join(
			"\n",
		),
	);
	const again = await bench.compare(["v:c0x-2"]);
	expect(again.exit).toBe(EXIT.stillRunning);
	const [second = "", ...none] = filesOf(again);
	expect(none).toEqual([]);
	expect(second).not.toBe(path);
	const asked = judgeFileRead(second);
	expect(asked.pairs).toHaveLength(2);
	expect(pairs.map(({ id }) => id)).not.toContain(asked.pairs[0]?.id);
	// the fresh judge gives one of the two
	writeFileSync(asked.picks, lineOf(asked.pairs[0] as never, holds("shorter")));
	const done = await bench.compare(["v:c0x-2"]);
	expect(done.exit).toBe(EXIT.done);
	expect(numbersIn(done).pairs).toEqual({ noPick: 1 });
	// 1 of 8 without a pick is over 1 in 10
	expect(numbersIn(done).caveat).toBe("pairs without a pick");
	expect(done.text).toContain("read with care: too many pairs have no pick");
});

test("judges that may not write: their lines handed over at once, whatever else is in them", async () => {
	const { bench, send } = await made(6, { n: "2" });
	await send("shorter", "2");
	const files = filesOf(await bench.compare(["v:c0x-2"]));
	const lines = files.flatMap((path) =>
		judgeFileRead(path).pairs.map((pair) => lineOf(pair, holds("shorter"))),
	);
	const done = await bench.compare(
		["v:c0x-2"],
		{ picks: "-" },
		`Here are my picks:\n${lines.join("\n")}\nDone.`,
	);
	expect(done.exit).toBe(EXIT.done);
	expect(numbersIn(done).evidence[0]).toMatchObject({ wins: 6, cases: 6 });
});

test("a judge's file that is gone is written again, the same", async () => {
	const { bench, send } = await made(6, { n: "1" });
	await send("shorter", "1");
	const [path = ""] = filesOf(await bench.compare(["v:c0x-2"]));
	const text = readFileSync(path, "utf8");
	rmSync(path);
	await bench.compare(["v:c0x-2"]);
	expect(readFileSync(path, "utf8")).toBe(text);
});

test("a version against itself: each pair in both orders, with two judges, and how often they agree", async () => {
	const { bench } = await made(6, { n: "2" });
	const first = await bench.compare(["original", "original"]);
	const files = filesOf(first);
	expect(files).toHaveLength(2);
	const seen = files.map((path) => judgeFileRead(path).pairs);
	const key = (replies: readonly string[]) => [...replies].sort().join("|");
	expect(new Set(seen[0]?.map(({ replies }) => key(replies)))).toEqual(
		new Set(seen[1]?.map(({ replies }) => key(replies))),
	);
	for (const pair of seen[0] ?? []) {
		const other = seen[1]?.find(
			({ replies }) => key(replies) === key(pair.replies),
		);
		expect(other?.replies).toEqual([pair.replies[1], pair.replies[0]]);
	}
	// a judge that always takes the first never agrees with itself
	judged(first, () => "1");
	const done = await bench.compare(["original", "original"]);
	expect(done.text).toContain("self-check, a version against itself");
	// a version against itself: its win rate near 50, its judge's consistency apart
	expect(done.text).toMatch(
		/self-check, a version against itself, per criterion near 50 is good: same on clear, answers them\npairwise consistency 0 %, 0 of 12 picks: the same pick when a pair is shown both ways round, 70 to 90 % is usual\nself-check failed: the pairwise judge picked the same both ways round 0 %/,
	);
	expect(numbersIn(done)).toMatchObject({
		consistency: { count: 0, of: 12 },
		second: { count: 0, of: 24 },
	});
});

test("--replies: the judge reads the reader's text; a reply without a line, and a line that is none, are refused", async () => {
	const { bench, send } = await made(6, { n: "2" });
	await send("shorter", "2");
	const { tries, variants } = bench.context.records;
	const lines = variants.takenNames().flatMap((name) =>
		tries.ofVariant(name).map((each) =>
			JSON.stringify({
				reply: `v:${name}/t:${each.n}`,
				text: name.endsWith("-2") ? `${name} as shown` : "",
			}),
		),
	);
	const flags = { replies: "rules/as-shown.jsonl", pairs: "2" };
	const lacking = await bench.compare(
		["v:c0x-2"],
		flags,
		lines.slice(1).join("\n"),
	);
	expect(lacking.exit).toBe(EXIT.refused);
	expect(lacking.text).toContain("--replies lacks 1 line: v:c0x/t:1");
	expect(
		(await bench.compare(["v:c0x-2"], flags, '{"reply":1}')).text,
	).toContain("--replies line 1 is no");
	// an empty reply loses, and no judge is asked
	const done = await bench.compare(["v:c0x-2"], flags, lines.join("\n"));
	expect(done.exit).toBe(EXIT.done);
	expect(numbersIn(done).evidence[0]).toMatchObject({ wins: 6, cases: 6 });
	expect(done.text).toMatch(/as-shown@[0-9a-f]{4}/);
	expect(detailOf(bench, 1).pairs[0]).toMatchObject({
		criteria: {
			clear: { pick: "a", why: "the other reply is empty: not judged" },
		},
		b: { text: "", raw: expect.stringContaining("original answer") },
	});
	// without the rule, another comparison
	const raw = await bench.compare(["v:c0x-2"], { pairs: "2" });
	expect(raw.text).toBe(done.text);
});

test("refused, each with the line that helps", async () => {
	const { bench, send } = await made(6, { n: "1" });
	const refusal = async (args: string[], flags = {}) => {
		const answer = await bench.compare(args, flags);
		expect(answer.exit).toBe(EXIT.refused);
		return `${answer.text} | ${answer.next.join(" ; ")}`;
	};
	expect(await refusal([])).toContain("compare needs a version");
	expect(await refusal(["v:nobody"])).toContain(
		"v:nobody is no version of exp:1",
	);
	expect(await refusal(["original"])).toContain("is the baseline itself");
	await send("shorter", "1");
	expect(await refusal(["v:c0x-2"], { pairs: "0" })).toContain(
		"--pairs takes 1 to 10",
	);
	// the same two, no answer left
	judged(await bench.compare(["v:c0x-2"]), holds("shorter"));
	await bench.compare(["v:c0x-2"]);
	expect(await refusal(["v:c0x-2"], { fresh: true })).toContain(
		"draw them first | gbench resend",
	);
	const plain = await made(6, { n: "1", good: "reads well" });
	await plain.send("shorter", "1");
	const why = await plain.bench.compare(["v:c0x-2"]);
	expect(why.exit).toBe(EXIT.refused);
	expect(why.text).toContain("a judge needs 2 to 5 criteria");
	expect(existsSync("nothing")).toBe(false);
});

test("--targets: the version's criteria, of the rubric only, lead its evidence line; refused without --version or with another name", async () => {
	const { bench, send } = await made(8);
	await send("shorter");
	const alone = await bench.experimentVerb({ targets: "clear" });
	expect(alone.exit).toBe(EXIT.refused);
	expect(alone.next).toEqual([
		"gbench experiment --version v12 --targets '<criterion>,<criterion>'",
	]);
	const unknown = await bench.experimentVerb({
		version: "v1",
		targets: "clear,warmth",
	});
	expect(unknown.exit).toBe(EXIT.refused);
	expect(unknown.text).toContain(
		"--targets takes the rubric's criteria, comma-separated (clear, answers them): not warmth",
	);
	const set = await bench.experimentVerb({
		version: "v1",
		targets: "answers them",
	});
	expect(set.exit).toBe(EXIT.done);
	expect(set.next).toEqual(["gbench compare v1"]);
	judged(await bench.compare(["v1"]), (one, two) => holds("shorter")(one, two));
	const done = await bench.compare(["v1"]);
	expect(done.text.split("\n")[1]).toBe(
		"better on answers them 100 % (63–100), clear 100 % (63–100)",
	);
	expect(done.next).toEqual(["gbench decide v1 keep '<reason>'"]);
});
