// What a graph's runs hold for an experiment on one of its steps, counted and explained the same by `start`, `try`, `show`
// and `gbench record`: its conversations, and why the other runs that came in are no case.
import { plural } from "../lib/plural";
import type { Records } from "../records";
import { caseSourcesOf } from "./case-sources";
import { type RecordedCases, recordedCases } from "./recorded-cases";

/** What came in and is no case of the step. */
export type Lacking = Pick<RecordedCases, "refused" | "silent" | "callsUnkept">;

const callsUnkeptText = (runs: number): string =>
	`${plural(runs, "run")} came in without ${runs === 1 ? "its" : "their"} model calls, which capture keeps: none can be replayed`;

/** Why runs that came in are no case, by what they lack. */
export function lackingTexts({
	refused,
	silent,
	callsUnkept,
}: Lacking): string[] {
	const [first] = refused;
	return [
		...(callsUnkept.length ? [callsUnkeptText(callsUnkept.length)] : []),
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

/**
 * `1 conversation of shop/write; 8 runs came in without their model calls, …`: what `gbench record` says of a graph with
 * no whole-graph case. The running experiment's own step is counted as `start` counts it; with none running, each step
 * that called a model over every run, in the database alone: no state is read, so a run `start` refuses still counts.
 * None when its steps say nothing, or the experiment is on the whole graph, whose cases are the pool's.
 */
export function stepCasesSaid(
	records: Records,
	graph: string,
): { text: string; callsUnkept: boolean } | undefined {
	const running = records.experiments.running();
	const read = running?.setup.file.read;
	if (running && read?.workOn.graph === graph) {
		const { step } = read.workOn;
		if (!step) return undefined;
		const found = recordedCases(
			records,
			records.project.folder,
			{ graph, step },
			caseSourcesOf(read.cases.from) ?? [],
			{ openedAt: running.opened },
		);
		const { size } = new Set(
			found.listed.map(({ conversation }) => conversation),
		);
		return {
			text: [
				size
					? conversationsOfStep(size, graph, step)
					: `no case of ${graph}/${step} yet`,
				...lackingTexts(found),
			].join("; "),
			callsUnkept: found.callsUnkept.length > 0,
		};
	}
	const { steps, callsUnkept } = records.runs.stepCallsOf(graph);
	if (!steps.length && !callsUnkept) return undefined;
	return {
		text: [
			steps
				.map(({ step, conversations }) =>
					conversationsOfStep(conversations, graph, step),
				)
				.join(", ") || `no case of ${graph} yet`,
			...(callsUnkept ? [callsUnkeptText(callsUnkept)] : []),
		].join("; "),
		callsUnkept: callsUnkept > 0,
	};
}

const conversationsOfStep = (count: number, graph: string, step: string) =>
	`${plural(count, "conversation")} of ${graph}/${step}`;
