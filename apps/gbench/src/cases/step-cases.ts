// What a graph's runs hold for an experiment on one of its steps, counted and explained the same by `start`, `try`, `show`
// and `gbench record`: its conversations, and why the other runs that came in are no case.
import { plural } from "../lib/plural";
import type { Records } from "../records";
import { caseSourcesOf } from "./case-sources";
import { type RecordedCases, recordedCases } from "./recorded-cases";

/** What came in and is no case of the step. */
export type Lacking = Pick<RecordedCases, "refused" | "silent" | "callsUnkept">;

/** Why runs that came in are no case, by what they lack. */
export function lackingTexts({
	refused,
	silent,
	callsUnkept,
}: Lacking): string[] {
	const [first] = refused;
	return [
		...(callsUnkept.length
			? [
					`${plural(callsUnkept.length, "run")} came in without ${callsUnkept.length === 1 ? "its" : "their"} model calls, which capture keeps: none can be replayed`,
				]
			: []),
		...(silent.length
			? [`${plural(silent.length, "run")} called no model there`]
			: []),
		...(first
			? [
					`${plural(refused.length, "case")} cannot be replayed, ${first.source}: ${first.why}`,
				]
			: []),
	];
}

/** Before anything was recorded. */
const EVER = new Date(0).toISOString();

/**
 * The cases a graph's steps have: the running experiment's own step, as `start` counts it; else each step that called a
 * model, over every run. None for an experiment on the whole graph, whose cases are the pool's.
 */
function casesByStep(
	records: Records,
	graph: string,
): { of: string; found: RecordedCases }[] {
	const { folder } = records.project;
	const running = records.experiments.running();
	const read = running?.setup.file.read;
	if (running && read?.workOn.graph === graph) {
		const { step } = read.workOn;
		if (!step) return [];
		const sources = caseSourcesOf(read.cases.from) ?? [];
		const open = { openedAt: running.opened };
		return [
			{
				of: `${graph}/${step}`,
				found: recordedCases(records, folder, { graph, step }, sources, open),
			},
		];
	}
	const everyRun = (step: string) => ({
		of: `${graph}/${step}`,
		found: recordedCases(
			records,
			folder,
			{ graph, step },
			[{ kind: "graph", graph }],
			{ openedAt: EVER },
		),
	});
	const { calling, ran } = records.runs.stepsOf(graph);
	if (calling.length)
		return calling
			.map(everyRun)
			.filter(({ found }) => found.listed.length || found.callsUnkept.length);
	// no model call was kept: any step whose runs could be cases says so for all
	for (const step of ran) {
		const each = everyRun(step);
		if (each.found.callsUnkept.length) return [{ ...each, of: graph }];
	}
	return [];
}

/**
 * `1 conversation of shop/write; 8 runs came in without their model calls, …`: what `gbench record` says of a graph with
 * no whole-graph case; none when its steps say nothing. `callsUnkept`: some runs lack the calls capture keeps.
 */
export function stepCasesSaid(
	records: Records,
	graph: string,
): { text: string; callsUnkept: boolean } | undefined {
	const steps = casesByStep(records, graph);
	const counted = steps.flatMap(({ of, found }) => {
		const { size } = new Set(
			found.listed.map(({ conversation }) => conversation),
		);
		return size ? [`${plural(size, "conversation")} of ${of}`] : [];
	});
	const [first] = steps;
	if (!first) return undefined;
	const callsUnkept = [
		...new Set(steps.flatMap(({ found }) => found.callsUnkept)),
	];
	// what one step lacks besides its calls says nothing of another
	const lacking =
		steps.length === 1 ? first.found : { refused: [], silent: [], callsUnkept };
	const none = `no case of ${steps.length === 1 ? first.of : graph} yet`;
	return {
		text: [counted.join(", ") || none, ...lackingTexts(lacking)].join("; "),
		callsUnkept: callsUnkept.length > 0,
	};
}
