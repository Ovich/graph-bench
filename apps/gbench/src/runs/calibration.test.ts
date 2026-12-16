// The human's calibration, through the page's routes: what they are shown names no side, and while they calibrate no
// route says what the judges found.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import type {
	CalibrationAct,
	CalibrationPairs,
	ComparisonDetail,
	ExperimentComparisons,
	ExperimentDetail,
	ExperimentList,
	LabDetail,
} from "@graph-bench/contracts";
import {
	activityResponse,
	calibratedResponse,
	calibrationResponse,
	comparisonResponse,
	comparisonsResponse,
	experimentResponse,
	experimentsResponse,
	labResponse,
} from "../instance/read-api";
import { comparedBench, holds, judged } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

/** v1 "shorter" beats the original and is kept on compare:1; 14 cases. */
async function made(cases = 14) {
	const { bench, send } = await comparedBench(cases);
	benches.push(bench);
	await send("shorter");
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	await bench.decide(["v1", "keep", "reads better"]);
	const context = bench.context as never;
	const { records } = bench.context;
	const told = async <Told>(answer: Response | Promise<Response>) =>
		(await (await answer).json()) as Told;
	return {
		bench,
		send,
		now: async () => calibrationResponse(context, "1"),
		act: async <Told = { left: number }>(act: CalibrationAct) => {
			const answer = await calibratedResponse(
				context,
				"1",
				new Request("http://x", { method: "POST", body: JSON.stringify(act) }),
			);
			return { status: answer.status, told: (await answer.json()) as Told };
		},
		all: () =>
			told<ExperimentComparisons>(comparisonsResponse(context, "exp:1")),
		one: () => told<ComparisonDetail>(comparisonResponse(context, "1")),
		experiment: () =>
			told<ExperimentDetail>(experimentResponse(context, "exp:1")),
		experiments: () => told<ExperimentList>(experimentsResponse(context)),
		activity: () =>
			told<{ text: string; command?: string }[]>(
				activityResponse(context, new URL("http://x/?since=0")),
			),
		lab: (name: string) => told<LabDetail>(labResponse(records, name)),
		records,
	};
}

test("18 pairs, none they opened; the same again when taken up later, each pick changed until the end", async () => {
	const { act, now, records } = await made();
	expect((await now()).status).toBe(404);
	const opened = records.comparisons
		.pairsOf(1)
		.filter((pair) => pair.case === "c0x")
		.map((pair) => pair.n);
	const { told } = await act<CalibrationPairs>({ act: "start", opened });
	expect([told.pairs.length, told.left]).toEqual([18, 18]);
	const asked = records.comparisons.get(1)?.setup.calibration?.pairs ?? [];
	const cases = asked.map(
		({ n }) =>
			records.comparisons.pairsOf(1).find((pair) => pair.n === n)?.case,
	);
	expect(cases).not.toContain("c0x");
	// nothing tells a side, a version, a try or a length: the words, the facts, an id of its own
	for (const pair of told.pairs) {
		expect(Object.keys(pair).sort()).toEqual(["facts", "id", "replies"]);
		expect(pair.replies.map((reply) => Object.keys(reply))).toEqual([
			["text"],
			["text"],
		]);
	}
	expect(JSON.stringify(told)).not.toMatch(/v1|v:c|"why:|compare:|"n":/);
	const [first, second] = told.pairs;
	type Better = "1" | "2" | "tie";
	const pick = (id = "", better: Better = "1", why?: string, was?: Better) =>
		act<{ left: number; now?: CalibrationPairs }>({
			act: "pick",
			id,
			better,
			...(why ? { why } : {}),
			...(was ? { was } : {}),
		});
	expect((await pick(first?.id, "1", "clearer")).told).toEqual({ left: 17 });
	// another tab, which has not seen that pick: refused with how it stands
	const late = await pick(first?.id, "tie");
	expect(late.status).toBe(409);
	expect(late.told.now?.pairs[0]).toMatchObject({
		better: "1",
		why: "clearer",
	});
	expect((await pick(first?.id, "2", "", "1")).told).toEqual({ left: 17 });
	expect((await pick(second?.id, "tie")).told).toEqual({ left: 16 });
	expect((await pick("no-such")).status).toBe(409);
	expect((await act({ act: "finish" })).status).toBe(409);
	expect(told).not.toHaveProperty("unseen");
	// taken up again
	const again = (await act<CalibrationPairs>({ act: "start", opened: [] }))
		.told;
	expect(again.pairs.map(({ id }) => id)).toEqual(
		told.pairs.map(({ id }) => id),
	);
	expect(again.pairs[0]).toMatchObject({ better: "2" });
	expect(again.pairs[0]).not.toHaveProperty("why");
	expect(((await (await now()).json()) as CalibrationPairs).left).toBe(16);
});

test("from the draw to the end no route says what the judges found; giving up shows all again, and the whole draw is open again", async () => {
	const {
		act,
		all,
		one,
		experiment,
		experiments,
		activity,
		bench,
		lab,
		records,
	} = await made();
	const found = async () =>
		JSON.stringify([
			await all(),
			await one(),
			await experiment(),
			await experiments(),
			await activity(),
			(await lab("c0x")).rounds,
		]);
	const SAYS =
		/"verdict":"(better|worse|not certain)"|"found":"|"grades":|"share"|reads better|confirmation|"choseBy"|"won"|"lost"|improved|regressed|inconclusive|win rate|onfirmed/;
	const before = await found();
	expect(before).toMatch(SAYS);
	const stamp = (await experiment()).comparisonsAt;
	const { told } = await act<CalibrationPairs>({ act: "start", opened: [] });
	// drawn, and nothing picked yet
	expect(await found()).not.toMatch(SAYS);
	const id = told.pairs[0]?.id ?? "";
	await act({ act: "pick", id, better: "1" });
	expect((await experiment()).comparisonsAt).not.toBe(stamp);
	await bench.show("compare:1");
	expect(await found()).not.toMatch(SAYS);
	expect((await all()).comparisons[0]).toMatchObject({
		n: 1,
		human: { judged: { count: 1, of: 18 } },
	});
	expect((await one()).pairs).toEqual([]);
	// the agent is told as ever
	expect((await bench.show("compare:1")).text).toContain("improved");
	await act({ act: "giveUp" });
	const after = await all();
	expect(after.comparisons[0]).not.toHaveProperty("human");
	expect(await found()).toMatch(SAYS);
	expect(after.comparisons[0]?.numbers?.verdict).toBe("better");
	const drawnNow = () =>
		records.comparisons
			.get(1)
			?.setup.calibration?.pairs.map((pair) => pair.n) ?? [];
	// given up, the whole draw again: a pair seen while correcting is not one opened
	for (const _ of [1, 2]) {
		await act({ act: "start", opened: [] });
		expect(drawnNow()).toHaveLength(18);
		expect((await experiments()).experiments[0]?.waitsForHuman).toBe("judging");
		// without a single pick too
		await act({ act: "giveUp" });
		expect(await found()).toMatch(SAYS);
	}
});

test("given up, the same pairs can be drawn again: one seen while correcting is not one opened", async () => {
	const { act, records } = await made(6);
	const all = records.comparisons.pairsOf(1).map((pair) => pair.n).sort((x, y) => x - y);
	const drawnNow = () =>
		(records.comparisons.get(1)?.setup.calibration?.pairs ?? []).map((pair) => pair.n).sort((x, y) => x - y);
	await act({ act: "start", opened: [] });
	expect(drawnNow()).toEqual(all);
	await act({ act: "giveUp" });
	const again = await act<CalibrationPairs>({ act: "start", opened: [all[0] ?? 0] });
	expect(again.told.pairs).toHaveLength(all.length - 1);
	expect(drawnNow()).toEqual(all.slice(1));
});

test("fewer pairs than usual because they saw the others: it says how many they have not seen", async () => {
	const { act, records } = await made();
	const all = records.comparisons.pairsOf(1).map((pair) => pair.n);
	const left = all.slice(0, 2);
	const opened = all.filter((n) => !left.includes(n));
	const { told } = await act<CalibrationPairs>({ act: "start", opened });
	expect(told.unseen).toBe(2);
	// after a reload too
	expect(
		(await act<CalibrationPairs>({ act: "start", opened: [] })).told.unseen,
	).toBe(2);
});

test("finished, their picks stand beside the judges' and in none of their numbers", async () => {
	const { act, all, one, records } = await made();
	const before = (await all()).comparisons[0]?.numbers;
	const { told } = await act<CalibrationPairs>({ act: "start", opened: [] });
	for (const [at, pair] of told.pairs.entries()) {
		const isFirst = pair.replies[0].text.includes("shorter");
		// eight agree with the judges, nine against, one no difference
		const better = at === 17 ? "tie" : isFirst === at < 8 ? "1" : "2";
		await act({ act: "pick", id: pair.id, better, why: at ? "" : "shorter" });
	}
	expect((await act({ act: "finish" })).told).toEqual({ left: 0 });
	const [comparison] = (await all()).comparisons;
	expect(comparison?.calibration).toMatchObject({
		judged: { count: 18, of: 18 },
		found: { a: 8, b: 9, ties: 1, judgeAgreement: { count: 8, of: 18 } },
	});
	expect(comparison?.numbers).toEqual(before);
	// who read its answers: the judges, whoever picked after them
	expect((await all()).versions[1]?.judged).toMatchObject({
		on: "comparison",
	});
	const theirs = (await one()).pairs.flatMap(
		({ calibration }) => calibration ?? [],
	);
	expect(theirs).toHaveLength(18);
	expect(theirs.filter(({ why }) => why)).toEqual([
		{ result: "won", why: "shorter" },
	]);
	expect((await act({ act: "giveUp" })).status).toBe(409);
	expect(records.comparisons.calibratingNow()).toEqual([]);
});

test("each reply: its number in the version by order of sending, when, and whether one before had read it; a try names its readers", async () => {
	const { one, bench, lab } = await made(6);
	const detail = await one();
	const calls = detail.pairs.map(({ a }) => a.call);
	expect([...calls].sort((x, y) => x - y)).toEqual(
		Array.from({ length: 18 }, (_, at) => at + 1),
	);
	const bySending = [...detail.pairs].sort((x, y) => x.a.call - y.a.call);
	const times = bySending.map(({ a }) => Date.parse(a.sentAt));
	expect(times).toEqual([...times].sort((x, y) => x - y));
	expect(detail.pairs.some(({ a, b }) => a.reused || b.reused)).toBe(false);
	// a resend goes on counting
	await bench.resend({ tag: "t", n: "1" });
	judged(await bench.compare(["v1", "v1"]), () => "tie");
	await bench.compare(["v1", "v1"]);
	const again = (await comparisonResponse(
		bench.context as never,
		"2",
	).json()) as ComparisonDetail;
	for (const { a, b } of again.pairs)
		for (const reply of [a, b]) expect(!!reply.reused).toBe(reply.call <= 18);
	const [tried] = (await lab("c0x")).rounds
		.filter(({ variant }) => variant === "c0x-2")
		.flatMap(({ tries }) => tries);
	expect(tried?.readBy).toEqual([1, 2]);
	// one number for an answer, in its lab and under a pair
	const replies = again.pairs.flatMap(({ a, b }) => [a, b]);
	const numbered = new Map(
		(
			await Promise.all(
				[...new Set(again.pairs.map((pair) => pair.case))].map(lab),
			)
		).flatMap(({ rounds }) =>
			rounds.flatMap(({ tries }) =>
				tries.map(({ address, call }) => [address, call]),
			),
		),
	);
	for (const { address, call } of replies)
		expect(numbered.get(address)).toBe(call);
});

test("a keep may rest on their picks, when they chose it; the CLI says them beside the share, and a call by its number", async () => {
	const { bench, send } = await comparedBench(8);
	benches.push(bench);
	await send("shorter");
	judged(await bench.compare(["v1"]), () => "tie");
	await bench.compare(["v1"]);
	const context = bench.context as never;
	const judge = async (act: CalibrationAct) =>
		(
			await calibratedResponse(
				context,
				"1",
				new Request("http://x", { method: "POST", body: JSON.stringify(act) }),
			)
		).json();
	const { pairs } = (await judge({
		act: "start",
		opened: [],
	})) as CalibrationPairs;
	for (const { id, replies } of pairs) {
		const better = replies[0].text.includes("shorter") ? "1" : "2";
		await judge({ act: "pick", id, better, why: "shorter" });
	}
	expect((await bench.compare(["v1"])).text).toContain(
		"human correction under way, 18 of 18 pairs so far: tell them nothing",
	);
	await judge({ act: "finish" });
	const said = await bench.compare(["v1"]);
	expect(said.text).toContain(
		'human correction: 18 pairs · 18 W · 0 L · 0 T for v1 "shorter"',
	);
	expect(said.text).toContain(
		"judges agree with the human on 0/0 decided pairs, 18 ties",
	);
	const keep = await bench.decide(["v1", "keep", "they chose it"], {
		on: "human",
	});
	expect(keep.text).toContain(
		"rests on the human's own picks of compare:1, 18 for it and 0 against",
	);
	const shown = (await bench.show("compare:1/1")).text;
	const theirs = pairs.length;
	const said1 = await Promise.all(
		Array.from({ length: 24 }, (_, at) => bench.show(`compare:1/${at + 1}`)),
	);
	expect(
		said1.filter(
			({ text }) =>
				text.includes("· human won") && text.includes("human: shorter"),
		),
	).toHaveLength(theirs);
	expect(shown).toMatch(/v1 "shorter" call \d+ {2}v:c\dx-2\/t:\d/);
});

test("the agent's translations: on both replies of a pair or on neither, for the human and never for a judge", async () => {
	const { act, one, bench, records } = await made();
	const pairsRead = records.comparisons.pairsOf(1);
	const lines = pairsRead.flatMap(({ a, b, case: of }) =>
		[a, ...(of === "c0x" ? [] : [b])].map((side) =>
			JSON.stringify({
				reply: `v:${side.variant}/t:${side.n}`,
				text: `in English: ${side.text}`,
			}),
		),
	);
	const given = (text: string) =>
		bench.compare(["v1"], { translations: "en.jsonl" }, text);
	expect((await given("{}")).text).toContain("--translations line 1 is no");
	expect((await given(lines.join("\n"))).exit).toBe(0);
	for (const { case: of, a, b } of (await one()).pairs)
		expect([a, b].map((reply) => !!reply.translation)).toEqual(
			of === "c0x" ? [false, false] : [true, true],
		);
	const { told } = await act<CalibrationPairs>({ act: "start", opened: [] });
	for (const { replies } of told.pairs)
		expect(!!replies[0].translation).toBe(!!replies[1].translation);
	expect(told.pairs.some(({ replies }) => replies[0].translation)).toBe(true);
});

test("records of before read in today's words: a self-check stored as same, a calibration stored as human; --json keeps the old names beside", async () => {
	const { act, all, bench, records } = await made(8);
	const { pairs } = (await act<CalibrationPairs>({ act: "start", opened: [] }))
		.told;
	for (const { id } of pairs) await act({ act: "pick", id, better: "1" });
	await act({ act: "finish" });
	judged(await bench.compare(["original", "original"]), () => "1");
	await bench.compare(["original", "original"]);
	// as 0.1.12-era records hold them
	const { Database } = await import("bun:sqlite");
	const database = new Database(
		join(records.project.recordsFolder, "records.sqlite"),
	);
	for (const { id, setup } of database
		.query<{ id: number; setup: string }, []>(
			"SELECT id, setup FROM comparisons",
		)
		.all()) {
		const { calibration, calibrationSeen, kind, ...rest } = JSON.parse(setup);
		database.run("UPDATE comparisons SET setup = ? WHERE id = ?", [
			JSON.stringify({
				...rest,
				kind: kind === "selfCheck" ? "same" : kind,
				...(calibration ? { human: calibration } : {}),
			}),
			id,
		]);
	}
	database.close();
	const { comparisons } = await all();
	const judgedByThem = comparisons.find((each) => each.n === 1);
	const check = comparisons.find((each) => each.kind === "selfCheck");
	expect(check).toMatchObject({ kind: "selfCheck" });
	expect(judgedByThem?.calibration?.found?.judgeAgreement).toBeDefined();
	// the old names beside the new, for 0.1.x readers
	expect(judgedByThem?.human).toEqual(judgedByThem?.calibration);
	expect(check?.numbers?.ordersAgree).toEqual(check?.numbers?.selfCheck);
	expect(judgedByThem?.againstItself).toEqual(judgedByThem?.selfCheck);
	expect((await bench.compare(["original", "original"])).text).toContain(
		"self-check, a version against itself",
	);
});
