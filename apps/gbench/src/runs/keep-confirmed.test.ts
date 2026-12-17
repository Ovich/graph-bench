// A keep borne out on new answers (the compare spec §3): what counts, what it stops, and every way around it that the two
// independent reviews found.
import { afterEach, expect, test } from "bun:test";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { Experiment } from "../experiment";
import type { ExperimentRecord } from "../records";
import {
	comparedBench,
	holds,
	judged,
	RUBRIC,
	type Rule,
	targetedAll,
} from "./compare-bench";
import { answered, labNames, type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
/** Never better or worse, whatever the lot: a tie on every pair. */
const even = (): Rule => () => "tie";
async function found(
	bench: TagBench,
	args: string[],
	rule: Rule,
	flags: Record<string, string | boolean> = {},
): Promise<VerbAnswer> {
	await targetedAll(bench, args);
	judged(await bench.compare(args, flags), rule);
	const { fresh: _, ...again } = flags;
	return bench.compare(args, again);
}
/** New answers of both, on the first cases. */
async function drawAgain(
	bench: TagBench,
	cases: number,
	n = "3",
	...of: string[]
) {
	for (const ending of of.length ? of : ["", "-2"])
		for (let at = 0; at < cases; at++)
			await bench.resend({ n }, [`v:c${at}x${ending}`]);
}
const keep = (bench: TagBench, version: string, agreed?: string) =>
	bench.decide(
		[version, "keep", "reads better"],
		agreed === undefined ? {} : { agreed },
	);
const isRefused = async (answer: Promise<VerbAnswer>) =>
	(await answer).exit === EXIT.refused;
const stateOf = (bench: TagBench, key = "why:shorter") =>
	Experiment.confirmation(
		bench.context as never,
		bench.context.records.experiments.get(1) as ExperimentRecord,
		key,
	);
const shown = async (bench: TagBench) =>
	(await bench.show("exp:1", { rounds: true })).text;
/** v1 "shorter" kept on compare:1, by the human unless said; v2 "kinder" beats it. */
async function kept(
	cases = 8,
	options: Parameters<typeof comparedBench>[1] & { waits?: true } = {},
) {
	const all = await comparedBench(cases, options);
	benches.push(all.bench);
	await all.send("shorter");
	await found(all.bench, ["v1"], holds("shorter"));
	const yes = await keep(all.bench, "v1", options.waits ? undefined : "yes");
	const next = async (words: string, version: string) => {
		await all.send(words);
		return found(all.bench, [version], holds(words));
	};
	return { ...all, yes, next };
}

test("the next keep waits for it or for the human's word; confirmed, it goes; no keep's answers are new", async () => {
	const { bench, yes, next } = await kept();
	expect(yes.text).toContain(
		'v1 "shorter" is kept. Part of what it gained may be luck: of versions no better than the original, about 1 in 40 looks better on its targets by chance. To check: fresh samples from both, about $',
	);
	expect(yes.next[0]).toBe("gbench confirm v1 --samples 5");
	const lucky = await next("kinder", "v2");
	expect(lucky.text).toContain(
		'the samples of v1 "shorter" are those that chose it (compare:1)',
	);
	expect(lucky.text).toContain("2 of 2 versions compared · compare:2");
	// another baseline does not lift it
	await bench.experimentVerb({ against: "original" });
	await found(bench, ["v2"], holds("kinder"));
	const early = await keep(bench, "v2");
	expect(early.exit).toBe(EXIT.refused);
	expect(early.text).toContain("That comes before the next keep");
	expect(early.next.at(-1)).toBe("gbench confirm v1 --samples 5");
	await drawAgain(bench, 8);
	const borne = await found(bench, ["v1", "original"], holds("shorter"), {
		fresh: true,
	});
	expect(borne.text).toContain(
		'v1 "shorter" is kept; on fresh samples its targets held up and the guardrails held (compare:4).',
	);
	expect(borne.next).toEqual(["gbench show '@exp'"]);
	expect(await isRefused(keep(bench, "v2"))).toBe(false);
	expect(await shown(bench)).toContain(
		'v1 "shorter" is kept; on fresh samples its targets held up and the guardrails held (compare:4).',
	);
	// the human's word lifts it too
	await next("calmer", "v3");
	expect(await isRefused(keep(bench, "v3"))).toBe(true);
	expect((await keep(bench, "v3", "keep it")).exit).toBe(EXIT.done);
});

test("less than most shared cases with two new pairs, answers a keep rests on, a look, lost sends: nothing is confirmed, and why", async () => {
	const { bench, next } = await kept(21);
	const old = await bench.compare(["v1", "original"], { fresh: true });
	expect(old.exit).toBe(EXIT.refused);
	await drawAgain(bench, 1, "2");
	const few = await found(bench, ["v1", "original"], even(), { fresh: true });
	expect(few.text).toContain(
		"it confirms nothing of the keep: on 1 of 21 cases that the keep rests on, with 2 fresh samples of both",
	);
	expect(few.next.at(-1)).toBe("gbench confirm v1 --samples 5");
	expect(stateOf(bench)).toMatchObject({ state: "waiting", by: [] });
	await next("kinder", "v2");
	expect(await isRefused(keep(bench, "v2"))).toBe(true);
	await drawAgain(bench, 21, "2");
	const look = await found(bench, ["v1", "original"], holds("shorter"), {
		fresh: true,
		pairs: "1",
	});
	expect(look.text).toContain("it confirms nothing of the keep: it is a pilot");
	await drawAgain(bench, 21, "2");
	bench.reply(() => new Response("{}", { status: 400 }));
	await bench.resend({ tag: "t", version: "original", n: "2" });
	const short = await found(bench, ["v1", "original"], holds("shorter"), {
		fresh: true,
	});
	expect(short.text).toContain("too many sends failed or pairs have no pick");
	expect(stateOf(bench)?.state).toBe("waiting");
}, 30_000);

test("typed the other way round it is the same comparison, and confirms", async () => {
	const { bench } = await kept();
	await drawAgain(bench, 8);
	const turned = await found(bench, ["original", "v1"], holds("shorter"), {
		fresh: true,
	});
	expect(turned.data).toMatchObject({ a: "why:shorter", b: "original" });
	expect(stateOf(bench)?.state).toBe("confirmed");
});

test("worse stands whatever is compared after it, until the human's word, however it is typed", async () => {
	const good = [
		...RUBRIC,
		{ name: "short", passes_when: "under 9 words", grader: "script" },
	];
	for (const on of [undefined, "human"]) {
		const { bench, send } = await kept(8, { good });
		bench.context.records.grades.add({
			target: { kind: "try", variant: "c1x-2", n: 1 },
			check: "short",
			ok: true,
			why: "3 words",
			by: "words.ts",
			source: "words.ts@1",
		});
		await drawAgain(bench, 8);
		const worse = await found(bench, ["v1", "original"], holds("original"), {
			fresh: true,
		});
		const ways = ["drop", "keep"].map(
			(kind) => `gbench decide v1 ${kind} '<reason>' --agreed '<their words>'`,
		);
		expect(worse.next).toEqual(ways);
		await drawAgain(bench, 8);
		await found(bench, ["v1", "original"], even(), { fresh: true });
		expect(await shown(bench)).toContain(
			"is kept, worse than the original on a target or a guardrail on fresh samples (compare:2, compare:3): human needed, keep it or go back.",
		);
		const waits = () =>
			Experiment.list(bench.context as never).experiments[0]?.waitsForHuman;
		expect(waits()).toBe("decision");
		await send("kinder");
		await found(bench, ["v2"], holds("kinder"));
		const next = await keep(bench, "v2");
		expect([next.exit, next.next]).toEqual([EXIT.refused, ways]);
		for (const kind of ["keep", "drop"])
			expect(await isRefused(bench.decide(["v1", kind, "x"]))).toBe(true);
		await Bun.sleep(5);
		await bench.decide(["v1", "keep", "it stays"], {
			agreed: "I keep it",
			...(on ? { on } : {}),
		});
		expect(stateOf(bench)?.state).toBe("not settled");
		expect(waits()).not.toBe("decision");
		expect(await isRefused(keep(bench, "v2"))).toBe(false);
	}
}, 30_000);

test("not settled lets the next keep go; asked again until better, the tries are counted", async () => {
	const { bench, next } = await kept();
	await drawAgain(bench, 8);
	await found(bench, ["v1", "original"], even(), { fresh: true });
	expect(await shown(bench)).toContain(
		"is kept; on fresh samples its targets did not clearly hold up (compare:2).",
	);
	await drawAgain(bench, 8);
	await found(bench, ["v1", "original"], holds("shorter"), { fresh: true });
	expect(await shown(bench)).toContain(
		"its targets held up on fresh samples, but only the second time it was asked (compare:3, compare:2).",
	);
	await next("kinder", "v2");
	expect(await isRefused(keep(bench, "v2"))).toBe(false);
});

test("a keep that waits for the human counts as one: the next waits, the luck is said, a confirmation before the yes holds", async () => {
	const { bench, next } = await kept(8, { waits: true });
	await bench.experimentVerb({ against: "v1" });
	const lucky = await next("kinder", "v2");
	expect(lucky.text).toContain("are those that chose it (compare:1)");
	expect(await isRefused(keep(bench, "v2"))).toBe(true);
	await drawAgain(bench, 8);
	await found(bench, ["v1", "original"], holds("shorter"), { fresh: true });
	const yes = await bench.decide(["v1", "keep"], { agreed: "yes" });
	expect(yes.text).toContain(
		"on fresh samples its targets held up and the guardrails held (compare:3)",
	);
	expect(yes.next).toEqual(["gbench show '@exp'"]);
	await keep(bench, "v2", "this one too");
	const ended = await bench.experimentVerb({ end: true });
	expect(ended.text).toContain(
		'v1 "shorter" is kept; on fresh samples its targets held up and the guardrails held (compare:3).',
	);
	expect(ended.text).toContain('Unconfirmed: v2 "kinder" is kept.');
});

test("a keep rests on the baseline alone, and says against whom; what the human kept only the human drops", async () => {
	const { bench, send } = await comparedBench(8);
	benches.push(bench);
	await send("good");
	await send("awful");
	await found(bench, ["v1"], holds("original"));
	await found(bench, ["v1", "v2"], holds("good"));
	const lost = await keep(bench, "v1");
	expect(lost.exit).toBe(EXIT.refused);
	expect(lost.text).toContain(
		"compare:1 against the original, worse on a target or a guardrail",
	);
	await found(bench, ["v2"], holds("awful"), { pairs: "1" });
	expect((await keep(bench, "v2")).text).toContain(
		"it was compared, but not with the baseline, the original",
	);
	await keep(bench, "v1", "I like it");
	const drop = await bench.decide(["v1", "drop", "superseded"]);
	expect([drop.exit, drop.next]).toEqual([
		EXIT.refused,
		["gbench decide v1 drop '<reason>' --agreed '<their words>'"],
	]);
	expect(
		(await bench.decide(["v1", "drop", "x"], { agreed: "drop it" })).exit,
	).toBe(EXIT.done);
	expect(stateOf(bench, "why:good")).toBeUndefined();
});

test("the original kept needs none; never sent, the first one compared with is the start", async () => {
	const { bench, send } = await comparedBench(8);
	benches.push(bench);
	await send("shorter");
	await found(bench, ["v1"], holds("original"));
	await keep(bench, "v:c0x", "the original stays");
	await send("kinder");
	await found(bench, ["v2"], holds("kinder"));
	expect(await isRefused(keep(bench, "v2"))).toBe(false);

	const bare = tagBench();
	benches.push(bare);
	await bare.experiment(50, "at-end", RUBRIC);
	let turn = 0;
	bare.reply(
		(_lab, _nth, system = "") =>
			new Response(
				[
					{
						type: "content_block_start",
						index: 0,
						content_block: { type: "text", text: "" },
					},
					{
						type: "content_block_delta",
						index: 0,
						delta: { type: "text_delta", text: `${system} answer ${turn++}` },
					},
					{ type: "message_stop" },
				]
					.map((event) => `data: ${JSON.stringify(event)}\n\n`)
					.join(""),
			),
	);
	for (const words of ["plain", "shorter", "kinder"]) {
		for (const name of labNames(8)) await bare.lab(name, "t", "asked", words);
		await bare.resend({ tag: "t", n: "3", why: words });
	}
	const versions = Compare.in(
		bare.context as never,
		bare.context.records.experiments.get(1) as ExperimentRecord,
	).versions;
	expect(versions.map(({ key }) => key)).not.toContain("original");
	await found(bare, ["v2", "v1"], holds("shorter"));
	const yes = await keep(bare, "v2", "yes");
	expect(yes.next.at(-2)).toBe("gbench confirm v2 --samples 5");
});

test("a version against itself never answers with another's files; another rule for the replies is a look", async () => {
	const { bench, send } = await comparedBench(8);
	benches.push(bench);
	await send("shorter");
	await bench.compare(["v1"]);
	const itself = await bench.compare(["v1", "v1"]);
	expect(itself.data).toMatchObject({ n: 2, kind: "selfCheck" });
	judged(await bench.compare(["v1"]), even());
	await bench.compare(["v1"]);
	const { tries, variants } = bench.context.records;
	const lines = variants
		.takenNames()
		.flatMap((name) =>
			tries.ofVariant(name).map(({ n }) =>
				JSON.stringify({
					reply: `v:${name}/t:${n}`,
					text: `${name.endsWith("-2") ? "shorter" : "original"} ${name} ${n}`,
				}),
			),
		)
		.join("\n");
	const flags = { replies: "two.jsonl" };
	judged(await bench.compare(["v1"], flags, lines), holds("shorter"));
	const other = await bench.compare(["v1"], flags, lines);
	expect(other.text).toContain("pilot, better on clear");
	expect((await bench.compare(["v1"], flags, lines)).text).toBe(other.text);
	expect((await bench.compare(["v1"])).data).toMatchObject({ n: 1 });
});

// ── the third look: what was left ────────────────────────────────────────

test("another baseline does not hide a loss to the start: only the human keeps, and the loss stands beside", async () => {
	const { bench, send } = await comparedBench(8);
	benches.push(bench);
	await send("good");
	await send("awful");
	await found(bench, ["v1"], holds("original"));
	await bench.experimentVerb({ against: "v2" });
	await found(bench, ["v1"], holds("good"));
	const lost = await keep(bench, "v1");
	expect([lost.exit, lost.next]).toEqual([
		EXIT.refused,
		["gbench show compare:1"],
	]);
	const theirs = await keep(bench, "v1", "I like it");
	const beside =
		"the human; beside it, compare:1 against the original, worse on a target or a guardrail";
	expect(theirs.text).toContain(`rests on ${beside}`);
	expect((await bench.show("v1")).text).toContain(
		"(the human; compare:1 against the original, worse on a target or a guardrail)",
	);
});

test("an outage voids the comparison after it, not those that follow", async () => {
	const { bench, send } = await comparedBench(8);
	benches.push(bench);
	await send("shorter");
	await found(bench, ["v1"], even());
	const { reply } = bench;
	reply(() => new Response("{}", { status: 400 }));
	for (const _ of [1, 2, 3]) await bench.resend({ tag: "t", n: "3" });
	reply((_lab, nth, system = "original") => answered(`${system} ${nth}`));
	await drawAgain(bench, 8);
	const first = await found(bench, ["v1"], holds("shorter"), { fresh: true });
	expect(first.text).toContain("too many samples failed on one side");
	await drawAgain(bench, 8);
	const second = await found(bench, ["v1"], holds("shorter"), { fresh: true });
	expect(second.text).toMatch(/vs the original \(baseline\)\nbetter on clear /);
	expect(second.data).toMatchObject({ failed: { a: 0, b: 0 } });
});

test("new answers on 19 of the 21 cases a keep rests on confirm it, on 18 not", async () => {
	for (const [cases, state] of [
		[19, "confirmed"],
		[18, "waiting"],
	] as const) {
		const { bench } = await kept(21);
		await drawAgain(bench, cases, "2");
		await found(bench, ["v1", "original"], holds("shorter"), { fresh: true });
		expect(stateOf(bench)?.state).toBe(state);
	}
}, 30_000);

test("a decision filed before it said against whom is read from its comparison", async () => {
	const { bench } = await kept();
	bench.context.records.verdicts.add({
		experiment: 1,
		variant: "c0x-2",
		kind: "next",
		what: "older",
		by: "agent",
		state: "held",
		restsOn: { on: "comparison", n: 1, found: "better" } as never,
	});
	expect(await shown(bench)).toContain(
		"older  (compare:1 against the original, better on its targets)",
	);
});

// ── the field: exp:19 kept v97 over the baseline v86, and was told to confirm it against the original ──

test("a keep over another baseline than the original is confirmed against that one: the lines name it, and it confirms", async () => {
	const { bench, send } = await comparedBench(8);
	benches.push(bench);
	await send("plain");
	await send("better");
	await bench.experimentVerb({ against: "v1" });
	await found(bench, ["v2"], holds("better"));
	const yes = await keep(bench, "v2", "ok i agree");
	expect(yes.next[0]).toBe("gbench confirm v2 --samples 5");
	expect(stateOf(bench, "why:better")).toMatchObject({
		state: "waiting",
		against: "why:plain",
	});
	await drawAgain(bench, 8, "3", "-2", "-3");
	const borne = await found(bench, ["v2", "v1"], holds("better"), {
		fresh: true,
	});
	expect(borne.text).toContain(
		'v2 "better" is kept; on fresh samples its targets held up and the guardrails held (compare:2).',
	);
	expect(stateOf(bench, "why:better")).toMatchObject({ state: "confirmed" });
});

test("a confirmed keep, the baseline named back to the original: show '@exp', show baseline and the read say the same baseline", async () => {
	const { bench } = await kept();
	await drawAgain(bench, 8);
	await found(bench, ["original", "v1"], holds("shorter"), {
		fresh: true,
	});
	expect(stateOf(bench)?.state).toBe("confirmed");
	await bench.experimentVerb({ baseline: "original" });
	const read = Compare.in(
		bench.context as never,
		bench.context.records.experiments.get(1) as ExperimentRecord,
	);
	expect(read.reference).toMatchObject({ version: "original", by: "against" });
	const line = "baseline the original · named the baseline";
	expect((await bench.show("@exp")).text).toContain(`\n${line}\n`);
	expect((await bench.show("baseline")).text.split("\n")[0]).toBe(line);
	// the kept version stays kept and confirmed, the original the baseline in the list too
	const listed = await shown(bench);
	expect(listed).toContain('Confirmed: v1 "shorter" is kept');
	expect(listed).toMatch(/\n {2}v1 .*kept human\n {2}original .*baseline\n/);
}, 30_000);
