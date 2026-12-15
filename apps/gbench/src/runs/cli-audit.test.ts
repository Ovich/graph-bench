// What an agent met walking the CLI on a filled bench: each scenario as it was met, and what it must say now.
import { afterEach, expect, test } from "bun:test";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { waitedOnHuman } from "../experiment/experiment-wait";
import { labVerb } from "../lab";
import type { ExperimentRecord } from "../records";
import {
	comparedBench,
	holds,
	judged,
	RUBRIC,
	type Rule,
} from "./compare-bench";
import { answered, type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

/** Judged by the rule, then the same line again: the verdict. */
async function found(
	bench: TagBench,
	args: string[],
	rule: Rule,
	flags: Record<string, string | boolean> = {},
): Promise<VerbAnswer> {
	judged(await bench.compare(args, flags), rule);
	return bench.compare(args, flags);
}
/** v1 "shorter" sent on every case and found improved by a whole comparison. */
async function improved(cases = 8) {
	const all = await comparedBench(cases);
	benches.push(all.bench);
	await all.send("shorter");
	await found(all.bench, ["v1"], holds("shorter"));
	return all;
}

const fileOf = (name: string, system?: string) => ({
	path: `requests/${name}.json`,
	text: JSON.stringify({
		model: "claude-haiku-5-5",
		max_tokens: 100,
		...(system ? { system } : {}),
		messages: [{ role: "user", content: `${name} what is asked` }],
	}),
});
const imported = (
	bench: TagBench,
	files: ReturnType<typeof fileOf>[],
	flags: Record<string, string> = {},
) =>
	labVerb(
		bench.context as never,
		{
			verb: "lab",
			args: [],
			flags: { "from-request": "requests", ...flags },
			folder: ".",
			files,
		} as VerbRequest,
	);

test("the original brought in, then a version before any send: the original stays the original", async () => {
	const bench = tagBench();
	benches.push(bench);
	await bench.experiment(50, "at-end", RUBRIC);
	const cases = ["rome", "oslo"];
	await imported(
		bench,
		cases.map((name) => fileOf(name)),
		{ tag: "t" },
	);
	await imported(
		bench,
		cases.map((name) => fileOf(name, "shorter")),
		{ tag: "t", why: "shorter" },
	);
	expect((await bench.resend({ tag: "t", n: "1" })).exit).toBe(EXIT.done);
	const original = await bench.resend({
		tag: "t",
		version: "original",
		n: "1",
	});
	expect(original.exit).toBe(EXIT.done);
	expect(bench.answeredOf("rome")).toBe(1);
	const versions = Experiment.versions(
		bench.context as never,
		bench.context.records.experiments.get(1) as ExperimentRecord,
	);
	expect(
		[...versions.values()].map(({ address, cases }) => [address, cases.size]),
	).toEqual([
		["v1", 2],
		["original", 2],
	]);
});

test("a keep or a rubric proposal waits for the human: wait and show '@exp' say so, exit 7, each named", async () => {
	const { bench } = await improved();
	const shown = await bench.show("@exp");
	expect(shown.exit).toBe(EXIT.done);
	await bench.decide(["v1", "keep", "clear +2"]);
	const asks = await bench.show("@exp");
	expect(asks.exit).toBe(EXIT.waitingOnHuman);
	expect(asks.text).toContain("waits for the human:\n  keep v1? human decides");
	const waited = await waitedOnHuman(bench.context as never, 10);
	expect([waited.exit, waited.text.split("\naddress")[0]]).toEqual([
		EXIT.waitingOnHuman,
		"still waiting for the human\n  keep v1? human decides",
	]);
	await bench.decide(["v1", "keep", "clear +2"], { agreed: "yes" });
	expect((await waitedOnHuman(bench.context as never, 10)).exit).toBe(
		EXIT.done,
	);
});

test("a version alone names its comparison with the baseline; a pilot's line keeps --pairs 1, and reads the pilot", async () => {
	const { bench, send } = await improved();
	const first = await bench.compare(["v1"], { pairs: "1" });
	expect(first.text).toContain("compare:2");
	expect(first.next).toEqual(["gbench compare v1 original --pairs 1"]);
	judged(first, holds("shorter"));
	expect(
		(await bench.compare(["v1", "original"], { pairs: "1" })).text,
	).toMatch(/^compare:2 /);
	await send("kinder");
	// v2 against v1 open, with its judge: v1 alone is still v1 against the baseline
	const open = await bench.compare(["v2", "v1"], { pairs: "1" });
	expect(open.text).toMatch(/^compare:3 /);
	expect((await bench.compare(["v1"], { pairs: "1" })).text).toMatch(
		/^compare:2 /,
	);
	// while judged, its show leads to the line that reads it; a pair to its comparison
	expect((await bench.show("compare:3")).next).toEqual([
		"gbench compare v2 v1 --pairs 1",
	]);
	expect((await bench.show("compare:1/1")).next).toEqual([
		"gbench show compare:1",
	]);
});

test("a version that is none: said with those there are", async () => {
	const { bench } = await improved();
	for (const answer of [
		await bench.show("v12"),
		await bench.decide(["v12", "keep", "clear +2"]),
		await bench.compare(["v12"]),
	])
		expect([answer.exit, answer.text.split("\n")[0]]).toEqual([
			EXIT.refused,
			"no v12 in exp:1 (v1)",
		]);
});

test("the human's yes with a reason of its own keeps that reason; another keep waits while one is proposed", async () => {
	const { bench, send } = await improved();
	await bench.decide(["v1", "keep", "clear +2"]);
	await send("kinder");
	await found(bench, ["v2"], holds("kinder"));
	const other = await bench.decide(["v2", "keep", "kinder +1"]);
	expect([other.exit, other.text.split("\n")[0]]).toEqual([
		EXIT.refused,
		'v1 "shorter" is proposed for keep: the human decides on it before another is kept',
	]);
	await bench.decide(["v1", "keep", "clear +2, answers +1"], { agreed: "yes" });
	const verdicts = bench.context.records.verdicts.of(1);
	expect(verdicts.filter((each) => each.kind === "keep")).toMatchObject([
		{ what: "clear +2, answers +1", agreedWords: "yes", state: "held" },
	]);
});

test("labs with no tag in common: a keep's check sends every case of both, and the comparison follows", async () => {
	const bench = tagBench();
	benches.push(bench);
	bench.reply((_lab, nth, system = "original") =>
		answered(`${system} answer ${nth}`),
	);
	const cases = ["c0", "c1", "c2", "c3", "c4", "c5"];
	await imported(
		bench,
		cases.map((name) => fileOf(name)),
	);
	await bench.experiment(50, "at-end", RUBRIC);
	for (const name of cases) await bench.resend({ n: "3" }, [name]);
	await imported(
		bench,
		cases.map((name) => fileOf(name, "shorter")),
		{ why: "shorter" },
	);
	for (const name of cases) await bench.resend({ n: "3" }, [name]);
	await found(bench, ["v1"], holds("shorter"));
	const kept = await bench.decide(["v1", "keep", "clear +2"], {
		agreed: "yes",
	});
	expect(kept.next.slice(0, 3)).toEqual([
		"gbench resend --version v1 --n 3",
		"gbench resend --version original --n 3",
		"gbench compare v1 original --fresh",
	]);
	const before = bench.total();
	for (const line of kept.next.slice(0, 2))
		expect(
			(await bench.resend({ version: line.split(" ")[3] as string, n: "3" }))
				.exit,
		).toBe(EXIT.done);
	expect(bench.total() - before).toBe(2 * cases.length * 3);
	const check = await bench.compare(["v1", "original"], { fresh: true });
	expect(check.exit).not.toBe(EXIT.refused);
});

test("--again alone: the last comparison of a version not decided yet; with every one decided, the list", async () => {
	const { bench } = await improved();
	const rubric = (
		flags: Record<string, string>,
		good: unknown = [
			RUBRIC[0],
			{ name: "dates", asks: "Is every date right?" },
		],
	) =>
		bench.experimentVerb(
			{ rubric: "r.json", ...flags },
			JSON.stringify({ good }),
		);
	// the same rubric again changes nothing
	const same = await rubric({ why: "again" }, RUBRIC);
	expect([same.exit, same.text]).toEqual([
		EXIT.refused,
		expect.stringContaining(
			"nothing changes: the rubric given is the one in force",
		),
	]);
	await bench.decide(["v1", "keep", "clear +2"], { agreed: "yes" });
	await rubric({ agreed: "only clarity" });
	const none = await bench.compare([], { again: true });
	expect([none.exit, none.text.split("\n").slice(0, 2)]).toEqual([
		EXIT.refused,
		[
			"--again alone takes the last comparison of a version not kept or dropped yet: none; name the two, rubric 2 judges them",
			"  compare:1  v1 vs original  rubric 1  v1 kept",
		],
	]);
});

test("what reads leads to a read: a tag's samples, a version's diff", async () => {
	const { bench } = await improved();
	expect((await bench.show("tag:t")).next).toEqual(["gbench show '@exp'"]);
	const diff = await bench.show("v1", { diff: true });
	expect(diff.next.some((line) => line.startsWith("gbench resend"))).toBe(
		false,
	);
});
