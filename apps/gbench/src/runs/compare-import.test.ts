// Verdicts judged outside the bench (the client's 944 lines for exp:19): a finished comparison of its own kind, its figures
// worked out as any; history wherever comparisons are shown, never what confirms or alone carries a keep.
import { afterEach, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { ExperimentRecord } from "../records";
import { comparedBench } from "./compare-bench";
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

/** As the client writes them: each pair twice, shown either way round, one paid judge, blind; `pickOf` says who wins a case. */
const linesOf = (
	cases: string[],
	pickOf: (at: number, first: "a" | "b") => "a" | "b" | "tie",
	grades?: (side: "a" | "b") => Record<string, number>,
) =>
	cases
		.flatMap((of, at) =>
			(["a", "b"] as const).map((first) =>
				JSON.stringify({
					a: `v:${of}-2/t:1`,
					b: `v:${of}/t:1`,
					first,
					criteria: { dates: pickOf(at, first) },
					why: "1: dates kept; 2: one lost",
					judge: "sonnet-judge-v5",
					blind: true,
					...(grades ? { grades: { a: grades("a"), b: grades("b") } } : {}),
				}),
			),
		)
		.join("\n");
const read = (bench: TagBench) =>
	Compare.in(
		bench.context as never,
		bench.context.records.experiments.get(1) as ExperimentRecord,
	);

test("imported: a finished comparison, its figures as any; said whose; no grades said, not zero; the same file twice refused", async () => {
	const { bench, cases, send } = await made(12, { n: "1" });
	await send("shorter", "1");
	const before = bench.context.records.comparisons.of(1).length;
	const give = (text: string, file = "v1-vs-original.jsonl") =>
		bench.compare(["v1", "original"], { import: file }, text);
	// one sample that is none of the version's: nothing is written
	const bad = linesOf(cases, () => "a").replace("v:c3x-2/t:1", "v:c3x-2/t:9");
	const refused = await give(bad);
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain('line 7: "a" is no sample of v1');
	expect(bench.context.records.comparisons.of(1)).toHaveLength(before);
	// a pick for the pair as a whole is refused, the per-criterion line shown
	const whole = await give(
		linesOf(cases, () => "a").replace(
			/"criteria":\{"dates":("[ab]")\}/g,
			'"pick":$1',
		),
	);
	expect(whole.exit).toBe(EXIT.refused);
	expect(whole.text).toContain(
		'a pick for the pair as a whole ("pick") is not read',
	);
	expect(whole.text).toContain('"criteria":{"<criterion>":"a"}');
	expect(bench.context.records.comparisons.of(1)).toHaveLength(before);
	// v1 wins 9 cases both ways round, ties 1, loses 2; the judge agrees with itself but on one case
	const text = linesOf(cases, (at, first) =>
		at < 9
			? "a"
			: at === 9
				? "tie"
				: at === 10
					? "b"
					: first === "a"
						? "a"
						: "b",
	);
	const done = await give(text);
	expect(done.exit).toBe(EXIT.done);
	const lines = done.text.split("\n");
	const [head = ""] = lines;
	const judges = lines.find((line) => line.startsWith("imported ·")) ?? "";
	expect(head).toMatch(
		/^compare:\d+ {2}v1 "shorter" vs the original \(baseline\)$/,
	);
	expect(lines[1]).toMatch(/^better on dates \d+ % /);
	expect(done.text).toContain("cases 12");
	// its judge named, its biases given whatever they are
	expect(done.text).toContain(
		"  judge sonnet-judge-v5, outside the bench, blind",
	);
	expect(done.text).toMatch(/\n {2}position bias \d+ %, 50 is none/);
	expect(judges).toContain(
		"imported · judged outside the bench · sonnet-judge-v5 · picks only · consistency 92 %",
	);
	expect(done.data).toMatchObject({
		kind: "imported",
		imported: { judge: "sonnet-judge-v5", blind: true },
		numbers: {
			evidence: [
				{
					criterion: "dates",
					wins: 9,
					ties: 2,
					losses: 1,
					cases: 12,
				},
			],
			consistency: { count: 11, of: 12 },
		},
	});
	expect(done.data).not.toHaveProperty("numbers.grades");
	// the same file again
	expect((await give(text)).text).toContain("this file is compare:");
	// grades where the judge gave them
	const graded = await bench.compare(
		["v1", "original"],
		{ import: "graded.jsonl" },
		linesOf(
			cases,
			() => "a",
			(side) => ({ dates: side === "a" ? 8 : 6 }),
		),
	);
	// v2-F1: each side's mean alone, no Δ beside it
	expect(graded.text).toMatch(/^ {2}dates +8\.0 +6\.0$/m);
	expect(graded.text).not.toMatch(/Δ|\+2\.0|99 % CI/);
	// a file that judges fewer cases than both versions have says so
	const fewer = await bench.compare(
		["v1", "original"],
		{ import: "fewer.jsonl" },
		linesOf(cases.slice(0, 10), () => "a"),
	);
	expect(fewer.text.split("\n")[1]).toMatch(/^better on .*10 of 12 cases/);
});

test("imported is history wherever comparisons are shown, and decides nothing that needs the bench's judges", async () => {
	const { bench, cases, send } = await made(12, { n: "3" });
	await send("shorter", "3");
	const { verdicts } = bench.context.records;
	// a decision filed before comparisons were asked for: it rests on nothing on record
	verdicts.add({
		experiment: 1,
		variant: "c0x-2",
		kind: "next",
		what: "reads better",
		by: "agent",
		state: "held",
	});
	const imported = await bench.compare(
		["v1", "original"],
		{ import: "old.jsonl" },
		linesOf(cases, () => "a"),
	);
	const n = (imported.data as { n: number }).n;
	const held = read(bench);
	// shown: the version's judgment, its line, the old decision's ground
	expect(held.versions[1]?.judged).toMatchObject({
		on: "comparison",
		n,
		imported: true,
	});
	expect(held.versions[1]?.comparison).toBe(n);
	expect(held.decisions[0]?.basis).toMatchObject({
		on: "comparison",
		n,
		imported: true,
	});
	expect((await bench.show("v1")).text).toContain(
		`continue: reads better (an imported comparison, compare:${n} against the original, not settled on its targets)`,
	);
	// decided: continue may rest on it, a keep not
	const going = await bench.decide(["v1", "go-on", "dates kept"]);
	expect(going.text).toContain(`rests on an imported comparison, compare:${n}`);
	const keep = await bench.decide(["v1", "keep", "dates kept"]);
	expect(keep.exit).toBe(EXIT.refused);
	// the bench's own comparison starts, the imported one is not its answer
	const own = await bench.compare(["v1"]);
	expect((own.data as { n: number }).n).not.toBe(n);
	expect(own.text).toContain("to judge");
	// kept on the human's word: an imported comparison with the start confirms nothing
	await bench.decide(["v1", "keep", "dates kept"], { agreed: "keep it" });
	await bench.compare(
		["v1", "original"],
		{ import: "after.jsonl" },
		linesOf(cases, () => "a").replaceAll("/t:1", "/t:2"),
	);
	expect(read(bench).decisions.at(-1)?.confirmation?.state).toBe("waiting");
});
