// The person's calibration through the agent's verb and the page's route (criterion-verdicts#D4–D8): baseline pairs
// shown blind, labelled per criterion, agreement per criterion once done; the labels never reach a judge's file.
import { afterEach, expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
	CalibrationLabelAct,
	CalibrationView,
	VerbRequest,
} from "@graph-bench/contracts";
import { calibrateVerb } from "../compare";
import { draw, standingOf, verify } from "../compare/calibration";
import { Experiment } from "../experiment";
import { labellingOf } from "../experiment/experiment-waits";
import {
	experimentCalibrationLabelledResponse,
	experimentCalibrationResponse,
} from "../instance/read-api";
import { comparedBench, filesOf, holds, judged } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

/** v1 "shorter" judged against the baseline on 14 cases; a draw of its pairs for the person. */
async function made() {
	const { bench, send } = await comparedBench(14);
	benches.push(bench);
	await send("shorter");
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	const context = bench.context as never;
	const experiment = bench.context.records.experiments.current();
	const rubric = experiment ? Experiment.rubrics(experiment).at(-1) : undefined;
	if (!rubric) throw new Error("no rubric");
	const view = async () =>
		(await experimentCalibrationResponse(
			context,
			"1",
		).json()) as CalibrationView;
	const labelled = async (act: CalibrationLabelAct) => {
		const answer = await experimentCalibrationLabelledResponse(
			context,
			"1",
			new Request("http://x", { method: "POST", body: JSON.stringify(act) }),
		);
		return { status: answer.status, told: await answer.json() };
	};
	return { bench, context, rubric, view, labelled };
}

test("the page is shown the draw blind, labels each criterion, and once done reads agreement per criterion", async () => {
	const { context, rubric, view, labelled } = await made();
	expect((await view()).state).toBe("not calibrated");
	const set = draw(context, rubric);
	expect("refused" in set).toBe(false);
	const shown = await view();
	expect(shown.state).toBe("labelling");
	const pairs = shown.set?.pairs ?? [];
	expect(pairs.length).toBeGreaterThan(0);
	for (const pair of pairs)
		expect(Object.keys(pair).sort()).toEqual([
			"case",
			"facts",
			"id",
			"labels",
			"replies",
		]);
	expect(
		JSON.stringify(pairs.map(({ case: _, ...shown }) => shown)),
	).not.toMatch(/v1|"n":|compare:|grades/);
	const criteria = shown.set?.criteria.map(({ name }) => name) ?? [];
	expect(criteria).toEqual(rubric.criteria.map(({ name }) => name));
	// a label kept at once; another tab that has not seen it is refused
	const [first] = pairs;
	const one = {
		act: "label",
		id: first?.id ?? "",
		criterion: criteria[0] ?? "",
	} as const;
	expect((await labelled({ ...one, pick: "A" })).status).toBe(200);
	expect((await labelled({ ...one, pick: "B" })).status).toBe(409);
	expect((await labelled({ ...one, pick: "B", was: "A" })).status).toBe(200);
	for (const pair of pairs)
		for (const criterion of criteria) {
			const shorterFirst = pair.replies[0].text.includes("shorter");
			const was = pair.labels[criterion];
			const now = (await view()).set?.pairs.find((each) => each.id === pair.id)
				?.labels[criterion];
			await labelled({
				act: "label",
				id: pair.id,
				criterion,
				pick: shorterFirst ? "A" : "B",
				...((now ?? was) ? { was: now ?? was } : {}),
			});
		}
	const done = await view();
	expect(done.state).toBe("done");
	expect(done.agreement?.map(({ criterion }) => criterion)).toEqual(criteria);
	for (const row of done.agreement ?? []) {
		expect(row.kappaCi[0]).toBeLessThanOrEqual(row.kappa);
		expect(["trusted", "not trusted"]).toContain(row.trust);
	}
});

test("gbench calibrate: refused before the self-check, every next: line runnable; a skip keeps their words", async () => {
	const { bench } = await made();
	const call = (flags: Record<string, string | boolean> = {}) =>
		calibrateVerb(
			bench.context as never,
			{
				verb: "calibrate",
				args: [],
				flags,
				folder: ".",
			} as VerbRequest,
		);
	const before = await call();
	expect(before.data).toMatchObject({
		refused: expect.stringContaining("self-check"),
	});
	expect(before.next).toEqual(["gbench compare baseline baseline"]);
	const skipped = await call({
		skip: "skip it, I trust these graders for now",
	});
	expect(skipped.text).toContain("“skip it, I trust these graders for now”");
	const view = (await experimentCalibrationResponse(
		bench.context as never,
		"1",
	).json()) as CalibrationView;
	expect(view).toMatchObject({
		state: "skipped",
		skipped: { words: "skip it, I trust these graders for now" },
	});
});

test("judge files never hold the person's labels", async () => {
	const { bench, context, rubric, view, labelled } = await made();
	draw(context, rubric);
	const { set } = await view();
	for (const pair of set?.pairs ?? [])
		for (const { name } of set?.criteria ?? [])
			await labelled({
				act: "label",
				id: pair.id,
				criterion: name,
				pick: "tie",
			});
	const again = await bench.compare(["v1", "v1"]);
	const files = filesOf(again);
	expect(files.length).toBeGreaterThan(0);
	for (const path of files) {
		const text = readFileSync(path, "utf8");
		for (const pair of set?.pairs ?? []) expect(text).not.toContain(pair.id);
		expect(text).not.toMatch(/calibrat|label/i);
	}
});

test("a correction of compare:N of before is dropped from the records at open: no overall pick stands for a criterion", async () => {
	const { bench } = await made();
	const { records } = bench.context;
	const { Database } = await import("bun:sqlite");
	const path = join(records.project.recordsFolder, "records.sqlite");
	const database = new Database(path);
	const old = {
		pairs: [{ n: 1, id: "x", first: "a", better: "1" }],
		finishedAt: "2026-12-01T00:00:00.000Z",
	};
	database.run(
		"UPDATE comparisons SET setup = json_set(setup, '$.calibration', json(?), '$.human', json(?), '$.calibrationSeen', json('[1]')) WHERE id = 1",
		[JSON.stringify(old), JSON.stringify(old)],
	);
	database.close();
	const { Records } = await import("../records");
	const reopened = Records.open(records.project.folder, {
		home: dirname(dirname(dirname(records.project.recordsFolder))),
		clock: () => new Date(),
	});
	const setup = reopened.comparisons.get(1)?.setup ?? {};
	reopened.close();
	expect(Object.keys(setup)).not.toContain("calibration");
	expect(Object.keys(setup)).not.toContain("human");
	expect(Object.keys(setup)).not.toContain("calibrationSeen");
});

/** The verb as the agent calls it, the self-check held. */
async function calling() {
	const made_ = await made();
	const held = spyOn(Experiment, "selfCheck").mockReturnValue({
		passed: true,
	} as never);
	const call = (
		flags: Record<string, string | boolean> = {},
		args: string[] = [],
	) =>
		calibrateVerb(
			made_.bench.context as never,
			{
				verb: "calibrate",
				args,
				flags,
				folder: ".",
			} as VerbRequest,
		);
	return { ...made_, call, held };
}

test("gbench calibrate exp:N calibrates the running experiment, or refuses another with why (v1-Q2)", async () => {
	const { call, held } = await calling();
	try {
		const other = await call({}, ["exp:24"]);
		expect(other.data).toMatchObject({
			refused: expect.stringContaining("exp:24 is not running, exp:1 is"),
		});
		expect(other.next).toEqual(["gbench calibrate exp:1"]);
		const running = await call({}, ["exp:1"]);
		expect(running.data).not.toHaveProperty("refused");
		expect(running.text).toContain("baseline pairs drawn");
	} finally {
		held.mockRestore();
	}
});

test("--skip while a draw is open closes it: show no longer says labelling (v2-F4)", async () => {
	const { call, held, view } = await calling();
	try {
		await call();
		expect((await view()).state).toBe("labelling");
		const skipped = await call({ skip: "not now" });
		expect(skipped.text).toContain("is closed");
		const after = await view();
		expect(after.state).toBe("skipped");
		expect(after.set).toBeUndefined();
	} finally {
		held.mockRestore();
	}
});

test("--judge-model while a draw is open is refused with why and a runnable next (v2-F8)", async () => {
	const { call, held } = await calling();
	try {
		await call();
		const told = await call({ "judge-model": "sonnet" });
		expect(told.data).toMatchObject({
			refused: expect.stringContaining("taken at the next draw"),
		});
		expect(told.next).toContain("gbench calibrate");
	} finally {
		held.mockRestore();
	}
});

test("the view names each criterion's grader, lists the rubric's checks, and each pair's case", async () => {
	const { context, rubric, view } = await made();
	draw(context, rubric);
	const shown = await view();
	expect(shown.criteria.map(({ grader }) => grader)).toEqual(
		rubric.criteria.map(({ grader }) => grader),
	);
	expect(shown.checks).toEqual(
		(rubric.checks ?? []).map(({ name, guardrail }) => ({
			name,
			...(guardrail ? { guardrail } : {}),
		})),
	);
	for (const pair of shown.set?.pairs ?? []) expect(pair.case).toBeTruthy();
});

test("--skip closing an open --verify draw clears the human wait: show no longer asks for labels (v2-F4)", async () => {
	const { call, held, context, rubric, bench } = await calling();
	try {
		const experiment = bench.context.records.experiments.current();
		if (!experiment) throw new Error("no experiment");
		const set = verify(context, rubric, rubric.criteria[0]?.name ?? "");
		expect("refused" in set).toBe(false);
		expect(labellingOf(context, experiment)).toBeDefined();
		await call({ skip: "not now" });
		expect(standingOf(context, experiment).open).toBeUndefined();
		expect(labellingOf(context, experiment)).toBeUndefined();
		const shown = await bench.show("@exp");
		expect(shown.text).not.toContain("Calibration page");
	} finally {
		held.mockRestore();
	}
});

test("each disagreement carries the grader's why, sides named A / B (v1-F4)", async () => {
	const { context, rubric, view, labelled } = await made();
	draw(context, rubric);
	const { set } = await view();
	for (const pair of set?.pairs ?? [])
		for (const { name } of set?.criteria ?? []) {
			const shorterFirst = pair.replies[0].text.includes("shorter");
			await labelled({
				act: "label",
				id: pair.id,
				criterion: name,
				pick: shorterFirst ? "B" : "A",
			});
		}
	const done = await view();
	const pairs = (done.disagreements ?? []).flatMap(({ pairs }) => pairs);
	expect(pairs.length).toBeGreaterThan(0);
	for (const pair of pairs) {
		expect(pair.why).toBeTruthy();
		expect(pair.why).not.toMatch(/(^|[\s;(])[12](:|$)/);
	}
});

test("--verify with no baseline pair left points to a fresh self-check, runnable as printed (v2-F17)", async () => {
	const { call, held, context, rubric, bench } = await calling();
	try {
		// every baseline pair asked once already
		let last: ReturnType<typeof draw> | undefined;
		for (let left = true; left; ) {
			const set = draw(context, rubric);
			last = set;
			left = !("refused" in set);
			if ("refused" in set) break;
			for (const pair of set.pairs)
				for (const criterion of set.criteria)
					bench.context.records.calibrations.label(
						set.n,
						pair.id,
						criterion,
						"tie",
					);
		}
		expect(last).toMatchObject({
			refused: expect.stringContaining("no baseline pair"),
			next: ["gbench compare baseline baseline --fresh"],
		});
		// a criterion unchanged since its labels carries them: there is nothing to verify on it
		const told = await call({ verify: rubric.criteria[0]?.name ?? "" });
		expect(told.data).toMatchObject({
			refused: expect.stringContaining("not due: nothing to verify"),
		});
		expect(told.next).toEqual(["gbench calibrate"]);
	} finally {
		held.mockRestore();
	}
});
