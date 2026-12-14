// What a decision rests on (the compare spec §4): another's judgment, never its author's; what a keep sets, and what follows.
import { afterEach, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { basisOf } from "../experiment/experiment-judged";
import { comparedBench, holds, judged } from "./compare-bench";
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
const experimentIn = (bench: TagBench) => {
	const experiment = bench.context.records.experiments.get(1);
	if (!experiment) throw new Error("no experiment");
	return experiment;
};
const bases = (bench: TagBench) =>
	bench.context.records.verdicts
		.of(1)
		.map((each) => [
			each.kind,
			basisOf(bench.context as never, experimentIn(bench), each),
		]);
const referenceIn = (bench: TagBench) =>
	Experiment.reference(bench.context as never, experimentIn(bench));
const compared = async (
	bench: TagBench,
	args: string[],
	flags: Record<string, string | boolean> = {},
) => {
	judged(await bench.compare(args, flags), holds("shorter"));
	return bench.compare(args, flags);
};

test("no one but its author has judged it: refused, and the answer is the command that gets a judge", async () => {
	const { bench, send } = await made(6, { n: "2" });
	await send("shorter", "2");
	for (const [kind, line] of [
		["go-on", "gbench compare v1 --pairs 1"],
		["drop", "gbench compare v1 --pairs 1"],
		["keep", "gbench compare v1"],
	] as const) {
		const refused = await bench.decide(["v:c0x-2", kind, "reads well"]);
		expect(refused.exit).toBe(EXIT.refused);
		expect(refused.text).toContain("no one but its author has judged it");
		expect(refused.next).toEqual([line]);
	}
	// the old verb and its old word, by the same condition
	expect((await bench.decide(["v:c0x-2", "next", "x"])).exit).toBe(
		EXIT.refused,
	);
	expect(bench.context.records.verdicts.of(1)).toEqual([]);
	// a question is no decision
	expect((await bench.decide(["v:c0x-2", "ask", "shorter still?"])).exit).toBe(
		EXIT.waitingOnHuman,
	);
});

test("a look is enough to go on or drop, never to keep; a full comparison is, with the human's yes", async () => {
	const { bench, send } = await made(6, { n: "2" });
	await send("shorter", "2");
	await compared(bench, ["v:c0x-2"], { pairs: "1" });
	const went = await bench.decide(["v1", "go-on", "promising"]);
	expect(went.text).toContain("rests on a look, compare:1");
	const keep = await bench.decide(["v:c0x-2", "keep", "it is better"]);
	expect(keep.exit).toBe(EXIT.refused);
	expect(keep.next).toEqual(["gbench compare v1"]);
	await compared(bench, ["v:c0x-2"]);
	const filed = await bench.decide(["v:c0x-2", "keep", "it is better"]);
	expect(filed.text).toContain("rests on compare:2");
	// until they say yes the reference stays
	expect(referenceIn(bench)).toEqual({ version: "original", by: "start" });
	const yes = await bench.decide(["v:c0x-2", "keep"], { agreed: "keep it" });
	expect(yes.exit).toBe(EXIT.done);
	expect(referenceIn(bench)).toMatchObject({
		version: "why:shorter",
		by: "keep",
	});
	expect(bases(bench)).toEqual([
		[
			"next",
			{
				on: "comparison",
				n: 1,
				look: true,
				against: "original",
				found: "leans better",
			},
		],
		["keep", { on: "comparison", n: 2, against: "original", found: "better" }],
	]);
});

test("the human, a script's count, a peer, no answer at all: each what it allows", async () => {
	const { bench, send } = await made(6, {
		n: "1",
		good: [
			{ name: "clear", asks: "Is it clear?" },
			{ name: "length", passes_when: "under 9 words", by: "script" },
		],
		more: { peers: [{ name: "editor", looks_for: "tone" }] },
	});
	await send("shorter", "1");
	const { records } = bench.context;
	expect(
		(await bench.decide(["v:c0x-2", "go-on", "x"], { by: "editor" })).exit,
	).toBe(EXIT.done);
	expect((await bench.decide(["v:c0x-2", "go-on", "x"])).text).toContain(
		"rests on editor's verdict",
	);
	// a peer is no ground for a keep
	expect((await bench.decide(["v:c0x-2", "keep", "x"])).exit).toBe(
		EXIT.refused,
	);
	records.grades.add({
		target: { kind: "try", variant: "c1x-2", n: 1 },
		check: "length",
		ok: true,
		why: "3 words",
		by: "words.ts",
		source: "words.ts@1",
	});
	expect((await bench.decide(["v:c0x-2", "keep", "x"])).text).toContain(
		"rests on the script's count of length",
	);
	expect(
		(await bench.decide(["v:c0x-2", "drop", "x"], { on: "check:dates" })).text,
	).toContain("nothing to rest on by --on check:dates");
	expect(
		(
			await bench.decide(["v:c0x-2", "drop"], {
				agreed: "no, drop it",
				on: "human",
			})
		).text,
	).toContain("rests on the human");
	bench.reply(() => new Response("{}", { status: 400 }));
	await send("silent", "1");
	const silent = [
		...Experiment.versions(
			bench.context as never,
			experimentIn(bench),
		).values(),
	].at(-1);
	const variant = `v:${[...(silent?.cases.values() ?? [])][0]?.name}`;
	expect((await bench.decide([variant, "go-on", "x"])).exit).toBe(EXIT.refused);
	expect((await bench.decide([variant, "drop", "it fails"])).text).toContain(
		"rests on its failed sends",
	);
});

test("what was decided before is read as it was: who marked it, or no other judge on record", async () => {
	const { bench, send } = await made(6, { n: "1" });
	await send("shorter", "1");
	const old = {
		experiment: 1,
		variant: "c0x-2",
		what: "reads better",
		by: "agent" as const,
	};
	const { verdicts } = bench.context.records;
	verdicts.add({ ...old, kind: "next", state: "held" });
	expect(bases(bench)).toEqual([
		["next", { on: "recorded", judged: "no other judge on record" }],
	]);
	// a keep that waits since before is confirmed as it stands
	verdicts.add({ ...old, kind: "keep", state: "waiting" });
	expect(
		(await bench.decide(["v:c0x-2", "keep"], { agreed: "yes" })).exit,
	).toBe(EXIT.done);
	expect(referenceIn(bench).by).toBe("keep");
});

test("after a keep: its answers again with the price, then how far from the original, on answers that chose nothing", async () => {
	const { bench, send } = await made(6, { n: "2" });
	await send("shorter", "2");
	await compared(bench, ["v:c0x-2"], { pairs: "2" });
	await bench.decide(["v:c0x-2", "keep", "better"]);
	const yes = await bench.decide(["v:c0x-2", "keep"], { agreed: "yes" });
	expect(yes.text).toMatch(
		/is kept for now\..* To check: new answers from both, about \$0\.\d+, judged again/,
	);
	expect(yes.next).toEqual([
		"gbench resend --tag t --version v1 --n 3",
		"gbench resend --tag t --version original --n 3",
		"gbench compare v1 original --fresh",
		"gbench show '@exp'",
	]);
	// a new version against answers that chose the reference: said
	await send("shorter and kinder", "2");
	const lucky = await compared(bench, ["v:c0x-3"], { pairs: "2" });
	expect(lucky.text).toContain(
		'the answers of v1 "shorter" are those that chose it (compare:1)',
	);
	// drawn again, they are taken first, and the distance is measured on them
	await bench.resend({ n: "2" }, ["v:c0x-2"]);
	for (const at of [1, 2, 3, 4, 5])
		await bench.resend({ n: "2" }, [`v:c${at}x-2`]);
	for (const at of [0, 1, 2, 3, 4, 5])
		await bench.resend({ n: "2" }, [`v:c${at}x`]);
	const far = await compared(bench, ["v:c0x-2", "original"], {
		fresh: true,
		pairs: "2",
	});
	expect(far.data).toMatchObject({ fresh: true, fromStart: true });
	expect(far.text).not.toContain("chose it");
	await bench.resend({ n: "1" }, ["v:c0x-3"]);
	await send("shorter and calmer", "2");
	const fair = await compared(bench, ["v:c0x-4"], { pairs: "2" });
	expect(fair.text).not.toContain("chose it");
});

test("--against names the reference, original goes back, a drop of a kept version cancels its keep, go on sets nothing", async () => {
	const { bench, send } = await made(6, { n: "2" });
	await send("shorter", "2");
	await compared(bench, ["v:c0x-2"], { pairs: "2" });
	await bench.decide(["v:c0x-2", "go-on", "x"]);
	expect(referenceIn(bench).by).toBe("start");
	await bench.experimentVerb({ baseline: "v:c1x-2" });
	expect(referenceIn(bench)).toMatchObject({
		version: "why:shorter",
		by: "against",
	});
	expect((await bench.compare(["v:c0x-2"])).exit).toBe(EXIT.refused);
	await bench.experimentVerb({ against: "original" });
	expect(referenceIn(bench)).toMatchObject({
		version: "original",
		by: "against",
	});
	expect((await bench.experimentVerb({ baseline: "v:nobody" })).exit).toBe(
		EXIT.refused,
	);
	await Bun.sleep(5);
	await bench.decide(["v:c0x-2", "keep", "x"]);
	await bench.decide(["v:c0x-2", "keep"], { agreed: "yes" });
	expect(referenceIn(bench).by).toBe("keep");
	await Bun.sleep(5);
	await bench.decide(["v:c0x-2", "drop", "it was luck"], { agreed: "drop" });
	expect(referenceIn(bench)).toMatchObject({
		version: "original",
		by: "against",
	});
});

test("gbench human: a question stops every send until their words come; the old ways of typing it go on working", async () => {
	const { bench, send } = await made(6, { n: "1" });
	const summary = () => Experiment.detail(bench.context as never, "exp:1");
	await send("shorter", "1");
	const asked = await bench.human(["Is the free evening a promise?"]);
	expect(asked.exit).toBe(EXIT.waitingOnHuman);
	expect(summary()).toMatchObject({
		state: "waiting for the human",
		waitsForHuman: "question",
	});
	expect((await bench.resend({ tag: "t", n: "1" })).exit).toBe(
		EXIT.waitingOnHuman,
	);
	const said = await bench.human([], "yes, keep it free");
	expect(said.text).toContain('the human: "yes, keep it free"');
	expect(summary()?.waitsForHuman).toBeUndefined();
	expect((await bench.resend({ tag: "t", n: "1" })).exit).toBe(EXIT.done);
	// typed as before: ask, then their words
	expect((await bench.decide(["v:c0x-2", "ask", "and Sunday?"])).exit).toBe(
		EXIT.waitingOnHuman,
	);
	await bench.experimentVerb({ answer: "Sunday too" });
	expect(summary()?.state).toBe("running");
	const person = await bench.decide(["v1", "drop", "it was luck"], {
		agreed: "drop it",
		on: "person",
	});
	expect(person.text).toContain("rests on the human");
	expect(bases(bench).at(-1)).toEqual(["drop", { on: "human" }]);
	expect((await bench.human([])).exit).toBe(EXIT.refused);
	const none = await made(6, { n: "1" });
	none.bench.context.records.experiments.update(1, { state: "ended" });
	expect((await none.bench.human(["Anything?"])).text).toContain(
		"ask them in the chat",
	);
});
