// The page's reads of the experiments overview and an experiment's setup (node-replay T10): composed here from experiment/,
// compare/, cases/, versions/ and replay/'s estimate, on the records as they stand. The overview is worked out once per
// records change and kept (AGENTS.md rule 0f: a page open never slows a command); no reader, judge or git runs on a read
// but gbench.json's, the repository root read once.
import type {
	ExperimentState,
	ExperimentsOverview,
	OverviewComparison,
	OverviewExperiment,
	OverviewNode,
	SetupCase,
	SetupView,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { Compare } from "../compare";
import { Experiment } from "../experiment";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";

const missing = (what: string) => new Response(what, { status: 404 });

/** An experiment's cases, those worked on first. */
function casesOf(records: Records, { setup }: ExperimentRecord) {
	const side = (set: "tuning" | "test") =>
		Cases.inSet(records, setup.cases?.[set]).map((found) => ({ found, set }));
	return [...side("tuning"), ...side("test")];
}

function overviewComparisonsOf(
	records: Records,
	state: ExperimentState,
): OverviewComparison[] {
	const comparisons = records.comparisons.of(state.n);
	return comparisons
		.sort((one, other) => other.n - one.n)
		.flatMap((record): OverviewComparison[] => {
			const comparison = Compare.stateOf(records, record.n);
			if (!comparison) return [];
			const decided = state.decisions.findLast(
				(each) => each.comparison === record.n,
			);
			const newer = newerOfSameKind(comparisons, record);
			const failsNow = [
				...new Set(
					comparison.verdicts.flatMap((each) =>
						(each.failsNow ?? []).map((failed) => failed.case),
					),
				),
			];
			return [
				{
					n: record.n,
					at: record.at,
					a: comparison.a,
					b: comparison.b,
					selfCheck: comparison.selfCheck,
					rubric: comparison.rubric,
					judged: comparison.files.every((file) => file.answered >= file.items),
					...(record.setup.set ? { set: record.setup.set } : {}),
					...(decided ? { decided } : {}),
					...(newer ? { supersededBy: newer.n } : {}),
					...(failsNow.length ? { failsNow } : {}),
					verdicts: comparison.verdicts
						// a guardrail read on other nodes is its own reading; the overview draws the criterion once
						.filter((each) => each.reading === each.criterion)
						.map((each) => ({
							criterion: each.criterion,
							grader: each.grader,
							standing: each.standing,
							...(each.winRate ? { winRate: each.winRate } : {}),
							...(each.difference ? { difference: each.difference } : {}),
							...(each.guardrail ? { guardrail: each.guardrail } : {}),
							...(each.olderRules ? { olderRules: each.olderRules } : {}),
						})),
				},
			];
		});
}

/** The newest comparison after `record` of the same versions, cases and kind: the one that replaced it (GP1 GUI-15). */
export const newerOfSameKind = (
	comparisons: ComparisonRecord[],
	record: ComparisonRecord,
): ComparisonRecord | undefined =>
	comparisons
		.filter(
			({ n, setup }) =>
				n > record.n &&
				setup.a === record.setup.a &&
				setup.b === record.setup.b &&
				(setup.set ?? "tuning") === (record.setup.set ?? "tuning") &&
				(setup.rubric ?? 1) === (record.setup.rubric ?? 1) &&
				Boolean(setup.checksOnly) === Boolean(record.setup.checksOnly),
		)
		.reduce<ComparisonRecord | undefined>(
			(newest, each) => (newest && newest.n > each.n ? newest : each),
			undefined,
		);

function overviewOf(records: Records): ExperimentsOverview {
	const nodes = new Map<string, OverviewNode>();
	// oldest first, so each graph's nodes keep the order they were first experimented on
	const experiments = records.experiments
		.list()
		.sort((one, other) => one.n - other.n);
	for (const record of experiments) {
		const state = Experiment.stateOf(records, record);
		const first = casesOf(records, record)[0]?.found;
		if (!first) continue;
		const key = `${first.graph}\n${first.node}`;
		const node = nodes.get(key) ?? {
			node: first.node,
			graph: first.graph,
			experiments: [],
		};
		const shown: OverviewExperiment = {
			n: state.n,
			address: state.address,
			question: state.question,
			phase: state.phase,
			opened: state.opened,
			spent: state.spent,
			...(state.rubrics.length > 1 ? { rubrics: state.rubrics } : {}),
			versions: (state.versions ?? []).map(({ name, original }) => ({
				name,
				original,
				...(state.keeps.some((each) => each.version === name)
					? { kept: true as const }
					: {}),
			})),
			comparisons: overviewComparisonsOf(records, state),
		};
		node.experiments.unshift(shown);
		nodes.set(key, node);
	}
	const byGraph = [...nodes.values()].sort((one, other) =>
		one.graph.localeCompare(other.graph),
	);
	return { nodes: byGraph };
}

/** The overview as last worked out, and the records' change mark it was worked out at. */
let keptOverview: { mark: string; overview: ExperimentsOverview } | undefined;

/** `GET /api/experiments`: `ExperimentsOverview`, worked out again only when the records changed. */
export function experimentsOverviewResponse(records: Records): Response {
	const mark = `${records.project.recordsFolder}\n${records.changeMark()}`;
	if (keptOverview?.mark !== mark)
		keptOverview = { mark, overview: overviewOf(records) };
	return Response.json(keptOverview.overview);
}

/** `GET /api/experiments/:n/setup`: `SetupView`, what an experiment is made of. */
export function setupResponse(
	records: Records,
	n: string | undefined,
): Response {
	const record = records.experiments.get(Number(n));
	if (!record) return missing(`no experiment ${n}`);
	const state = Experiment.stateOf(records, record);
	const cases = casesOf(records, record);
	const first = cases[0]?.found;
	const view: SetupView = {
		experiment: state,
		...(first ? { node: { name: first.node, graph: first.graph } } : {}),
		cases: cases.map(
			({ found, set }): SetupCase => ({
				name: found.name,
				node: found.node,
				namespace: found.namespace,
				sourceRun: found.sourceRun,
				calls: found.calls,
				set,
			}),
		),
		recordings: new Set(cases.map(({ found }) => found.sourceRun)).size,
		versions: (state.versions ?? [])
			.flatMap(({ name }) => records.versions.get(name) ?? [])
			.map((version) => ({
				name: version.name,
				ref: version.ref,
				commit: version.commit,
				...(version.why ? { why: version.why } : {}),
				original: version.original,
				changes: version.changes,
				...(version.original && state.samples.reused
					? { reused: state.samples.reused }
					: {}),
			})),
	};
	return Response.json(view);
}
