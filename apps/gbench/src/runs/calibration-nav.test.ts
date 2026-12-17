// Going back over the labels (the person's "can no longer go back to any pair i did"): once every pair is labelled each
// can still be changed, every change kept with its time, until the person confirms; after that none changes. Every
// criterion with a disagreement is listed, and `calibrate --disagreements` names the page's view of it.
import { afterEach, expect, test } from "bun:test";
import type { CalibrationView } from "@graph-bench/contracts";
import { calibrateVerb, disagreementsLinkOf } from "../compare/calibrate-verb";
import {
	agreementOf,
	carriedOf,
	draw,
	dueCriteria,
	labelledUnder,
} from "../compare/calibration";
import { Experiment } from "../experiment";
import {
	experimentCalibrationLabelledResponse,
	experimentCalibrationResponse,
} from "../instance/read-api";
import { comparedBench, holds, judged } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

async function labelledDraw() {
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
	const post = async (act: object) => {
		const answer = await experimentCalibrationLabelledResponse(
			context,
			"1",
			new Request("http://x", { method: "POST", body: JSON.stringify(act) }),
		);
		return { status: answer.status, told: await answer.json() };
	};
	draw(context, rubric);
	const shown = await view();
	const criteria = shown.set?.criteria.map(({ name }) => name) ?? [];
	// the person picks the longer reply each time: the graders, picking the shorter, disagree on every pair
	for (const pair of shown.set?.pairs ?? [])
		for (const criterion of criteria)
			await post({
				act: "label",
				id: pair.id,
				criterion,
				pick: pair.replies[0].text.includes("shorter") ? "B" : "A",
			});
	return { bench, view, post, criteria };
}

test("after the last label every pair can be reopened and changed, each change kept, until the person confirms", async () => {
	const { view, post, criteria } = await labelledDraw();
	const done = await view();
	expect(done.state).toBe("done");
	const set = done.set;
	if (!set) throw new Error("no set");
	expect(set.pairs.length).toBe(set.labelled.of);
	expect(set.changes).toBe(0);
	const [first] = set.pairs;
	const criterion = criteria[0] ?? "";
	const was = first?.labels[criterion];
	const changed = await post({
		act: "label",
		id: first?.id,
		criterion,
		pick: was === "A" ? "tie" : "A",
		was,
	});
	expect(changed.status).toBe(200);
	expect((await view()).set?.changes).toBe(1);
	expect((await post({ act: "confirm", n: set.n + 1 })).status).toBe(409);
	expect((await post({ act: "confirm", n: set.n })).status).toBe(200);
	const confirmed = await view();
	expect(confirmed.set?.confirmed).toBeDefined();
	expect(confirmed.set?.pairs).toEqual([]);
	const after = await post({
		act: "label",
		id: first?.id,
		criterion,
		pick: "B",
		was: was === "A" ? "tie" : "A",
	});
	expect(after.status).toBe(409);
});

test("a draw not wholly labelled cannot be confirmed", async () => {
	const { bench, send } = await comparedBench(14);
	benches.push(bench);
	await send("shorter");
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	const context = bench.context as never;
	const experiment = bench.context.records.experiments.current();
	const rubric = experiment ? Experiment.rubrics(experiment).at(-1) : undefined;
	if (!rubric) throw new Error("no rubric");
	const set = draw(context, rubric);
	if ("refused" in set) throw new Error(set.refused);
	const answer = await experimentCalibrationLabelledResponse(
		context,
		"1",
		new Request("http://x", {
			method: "POST",
			body: JSON.stringify({ act: "confirm", n: set.n }),
		}),
	);
	expect(answer.status).toBe(409);
	expect(((await answer.json()) as { refused: string }).refused).toMatch(
		/still to label/,
	);
});

test("every criterion with a disagreement is listed; --disagreements names the page's view of it", async () => {
	const { bench, view, criteria } = await labelledDraw();
	const done = await view();
	expect(done.disagreements?.map(({ criterion }) => criterion).sort()).toEqual(
		[...criteria].sort(),
	);
	const criterion = criteria[0] ?? "";
	const answer = await calibrateVerb(
		{
			...(bench.context as object),
			pageUrl: "http://localhost:47000/",
		} as never,
		{
			verb: "calibrate",
			args: [],
			flags: { disagreements: criterion },
		} as never,
	);
	const link = disagreementsLinkOf("http://localhost:47000/", 1, criterion);
	expect(link).toBe(
		`http://localhost:47000/#exp:1/calibration/disagreements/${encodeURIComponent(criterion)}`,
	);
	expect(JSON.stringify(answer)).toContain(
		`#exp:1/calibration/disagreements/${encodeURIComponent(criterion)}`,
	);
});

test("a criterion's calibration carries to a rubric that changed only another; only the changed one is due", async () => {
	const { bench, post, criteria } = await labelledDraw();
	const context = bench.context as never;
	const experiment = bench.context.records.experiments.current();
	const rubric = experiment ? Experiment.rubrics(experiment).at(-1) : undefined;
	if (!experiment || !rubric) throw new Error("no rubric");
	const [changedName, keptName] = criteria;
	if (!changedName || !keptName) throw new Error("two criteria needed");
	const view = (await (
		await experimentCalibrationResponse(context, "1")
	).json()) as CalibrationView;
	await post({ act: "confirm", n: view.set?.n });
	const next = {
		...rubric,
		n: rubric.n + 1,
		criteria: rubric.criteria.map((each) =>
			each.name === changedName
				? { ...each, asks: `${each.asks} Reworded.` }
				: each,
		),
	};
	expect(dueCriteria(context, experiment, next)).toEqual([changedName]);
	const kept = agreementOf(context, experiment, next, keptName);
	expect(kept?.fromRubric).toBe(rubric.n);
	expect(agreementOf(context, experiment, next, changedName)).toBeUndefined();
	expect(carriedOf(context, experiment, next, keptName)).toBeDefined();
	expect(
		labelledUnder(context, experiment, changedName, rubric.n),
	).toBeDefined();
});
