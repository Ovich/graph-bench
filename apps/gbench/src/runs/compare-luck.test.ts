// What keeps luck out of a decision (the independent review of the statistics, 2026-12-14): how many answers a verdict takes,
// what each new comparison may read, a keep borne out on new answers before the next, and all of it said where one decides.
import { afterEach, expect, test } from "bun:test";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { findingOf } from "../compare/compare-numbers";
import { numbersIn } from "../compare/compare-reads";
import { pairsPicked } from "../compare/judge-files";
import { Experiment } from "../experiment";
import type { ComparisonRecord, PairRecord } from "../records";
import {
	comparedBench,
	filesOf,
	holds,
	judged,
	type Rule,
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

const even = (): Rule => {
	let at = 0;
	return () => (at++ % 2 ? "1" : "2");
};
/** A comparison from its start to its answer. */
async function found(
	bench: TagBench,
	args: string[],
	rule: Rule,
	flags: Record<string, string | boolean> = {},
): Promise<VerbAnswer> {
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
	expect(refused.text).toContain("compare:1 found it worse: only the human");
	expect(refused.next).toEqual(["gbench show compare:1"]);
	const theirs = await keep(bench, "v1", "I like it");
	expect(theirs.exit).toBe(EXIT.done);
	expect(theirs.text).toContain("rests on the human");
	const drop = await bench.decide(["v1", "drop", "it lost"]);
	expect(drop.text).toContain("rests on compare:1, worse");
});

test("one answer a case is a look, whatever is asked, and its replies are never judged again for a verdict", async () => {
	const { bench, send } = await made(7, { n: "1" });
	await send("shorter", "1");
	const look = await found(bench, ["v1"], holds("shorter"));
	expect(look.text).toContain("a look, leans better");
	expect(look.next).toEqual([
		"gbench resend --tag t --version original --n 3",
		"gbench resend --tag t --n 3",
		"gbench compare v1",
		"gbench decide v1 go-on '<reason>'",
	]);
	const again = await bench.compare(["v1"]);
	expect(again.exit).toBe(EXIT.refused);
	expect(again.text).toContain("compare:1, a look, has read them");
	expect(again.next).toEqual(look.next.slice(0, 3));
	for (const line of again.next.slice(0, 2))
		await bench.resend({
			tag: "t",
			n: "3",
			...(line.includes("original") ? { version: "original" } : {}),
		});
	const full = await found(bench, ["v1"], holds("shorter"));
	expect(full.text).toContain("against the one to beat, the original: better");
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
		earlier: [
			{ n: 1, found: "not certain" },
			{ n: 2, found: "leans neither way" },
		],
	});
	expect(fresh.text).toContain(
		"comparison 3 of these two: compare:1 was not certain, compare:2 leans neither way, a look",
	);
	expect(fresh.text).toContain(": better, on 6 of 14 cases\n");
	const shown = await bench.show("exp:1");
	expect(shown.text).toContain("better, on 6 of 14 cases  compare:3");
});

test("a keep waits for new answers before the next keep, or for the human's word; no keep's answers count as new", async () => {
	const { bench, send } = await made(6);
	await send("shorter");
	await found(bench, ["v1"], holds("shorter"));
	const kept = await keep(bench, "v1", "yes");
	expect(kept.text).toContain("not confirmed on new answers yet");
	await send("kinder");
	const lucky = await found(bench, ["v2"], holds("kinder"));
	expect(lucky.text).toContain(
		'the answers of v1 "shorter" are those that chose it (compare:1)',
	);
	expect(lucky.text).toContain(
		"2 versions compared; about 1 in 40 looks better by luck alone",
	);
	// another one to beat does not lift it
	await bench.experimentVerb({ against: "original" });
	const early = await keep(bench, "v2");
	expect(early.exit).toBe(EXIT.refused);
	expect(early.text).toContain("that comes before the next keep");
	expect(early.next.at(-1)).toBe("gbench compare v1 original --fresh");
	expect((await bench.show("exp:1")).text).toContain(
		"keep, not confirmed on new answers yet: reads better",
	);
	// their word lifts it
	expect((await keep(bench, "v2", "keep it")).exit).toBe(EXIT.done);
	const onOld = await found(bench, ["v2", "original"], holds("kinder"));
	expect(onOld.text).toContain(
		'the answers of v2 "kinder" are those that chose it (compare:2)',
	);
	await drawAgain(bench, 6, "", "-3");
	const borne = await found(bench, ["v2", "original"], holds("kinder"), {
		fresh: true,
	});
	for (const n of [1, 2, 3])
		expect(shared(readBy(bench, 4), readBy(bench, n))).toEqual([]);
	expect(borne.text).not.toContain("chose it");
	expect(borne.next).toEqual(["gbench show '@exp'"]);
	expect((await bench.show("exp:1")).text).toContain(
		"keep, confirmed on new answers (compare:4): reads better",
	);
	await send("calmer");
	await found(bench, ["v3"], holds("calmer"));
	expect((await keep(bench, "v3")).exit).not.toBe(EXIT.refused);
});

for (const [said, rule, isNextKept] of [
	["did not confirm it (compare:2, not certain)", even, true],
	["worse than the original on new answers", () => holds("original"), false],
] as const)
	test(`a keep new answers do not bear out: ${said}`, async () => {
		const { bench, send } = await made(8);
		await send("shorter");
		await found(bench, ["v1"], holds("shorter"));
		await keep(bench, "v1", "yes");
		await drawAgain(bench, 8, "", "-2");
		const on = await found(bench, ["v1", "original"], rule(), { fresh: true });
		expect((await bench.show("exp:1")).text).toContain(said);
		await send("kinder");
		await found(bench, ["v2"], holds("kinder"));
		const next = await keep(bench, "v2");
		expect(next.exit === EXIT.refused).toBe(!isNextKept);
		if (isNextKept) return;
		// luck, then: the human keeps it or goes back
		const ways = [
			"gbench decide v1 drop '<reason>' --agreed '<their words>'",
			"gbench decide v1 keep '<reason>' --agreed '<their words>'",
		];
		expect(on.next).toEqual(ways);
		expect(next.next).toEqual(ways);
		expect((await bench.decide(["v1", "drop", "x"])).exit).toBe(EXIT.refused);
		const waits = () =>
			Experiment.list(bench.context as never).experiments[0]?.waitsForHuman;
		expect(waits()).toBe("decision");
		await Bun.sleep(5);
		expect((await keep(bench, "v1", "it stays")).exit).toBe(EXIT.done);
		expect(waits()).not.toBe("decision");
		expect((await keep(bench, "v2")).exit).not.toBe(EXIT.refused);
	});

test("a rubric no judge can read has nothing to bear a keep out: none is asked for", async () => {
	const { bench, send } = await made(6, { n: "1", good: "it reads well" });
	await send("shorter", "1");
	const kept = await keep(bench, "v1", "yes");
	expect(kept.exit).toBe(EXIT.done);
	expect(kept.text).not.toContain("confirmed");
	expect(kept.next).toEqual(["gbench show '@exp'"]);
});

test("what a comparison found is kept as it ends, the same as a read works out", async () => {
	const { bench, send } = await made(8);
	await send("shorter");
	await found(bench, ["v1"], holds("shorter"));
	await found(bench, ["v1"], holds("shorter"), { pairs: "1" });
	const { comparisons } = bench.context.records;
	for (const record of comparisons.of(1)) {
		const numbers = numbersIn(record, comparisons.pairsOf(record.id));
		expect(numbers && findingOf(record.setup.kind, numbers)).toBe(
			(record as ComparisonRecord).setup.found,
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
	const line = (better: string) =>
		JSON.stringify({
			pair: "p-1",
			grades_1: { clear: 8 },
			grades_2: { clear: 3 },
			better,
			why: "",
		});
	const picked = (text: string, held = pair) =>
		pairsPicked(text, [held], [{ name: "clear", asks: "" }]);
	expect(picked(`${line("1")}\n${line("1")}`)[0]?.twice).toBeUndefined();
	const [twice] = picked(`${line("1")}\n${line("2")}`);
	expect(twice).toMatchObject({ better: "a", twice: true });
	// the second one written after the first was read
	expect(picked(line("2"), { ...pair, better: "a" })[0]).toMatchObject({
		better: "a",
		twice: true,
	});
});
