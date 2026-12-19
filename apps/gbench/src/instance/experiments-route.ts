// The page's reads of the experiments overview and the start wizard (node-replay T10): composed here from experiment/,
// compare/, cases/, versions/ and replay/'s estimate, on the records as they stand. The overview is worked out once per
// records change and kept (AGENTS.md rule 0f: a page open never slows a command); no reader, judge or git runs on a read
// but gbench.json's, the repository root read once.
import type {
	ExperimentState,
	ExperimentsOverview,
	OverviewComparison,
	OverviewExperiment,
	OverviewNode,
	SpendEstimate,
	WizardCase,
	WizardVersion,
	WizardView,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { Compare } from "../compare";
import { Experiment } from "../experiment";
import type { CaseRecord, ComparisonRecord, Records } from "../records";
import { Replay } from "../replay";
import { Versions } from "../versions";

/** Samples per case and version a round is priced at before the agent names `--n` (the wizard's `resend … --n 3 --dry`). */
const ESTIMATE_N = 3;

const missing = (what: string) => new Response(what, { status: 404 });

function casesOf(records: Records, state: ExperimentState): CaseRecord[] {
	const { cases } = state;
	if (!cases) return [];
	return [
		...Cases.tagged(records, cases.tuning.tag),
		...(cases.test ? Cases.tagged(records, cases.test.tag) : []),
	];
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
	let draft: ExperimentsOverview["draft"];
	// oldest first, so each graph's nodes keep the order they were first experimented on
	const experiments = records.experiments
		.list()
		.sort((one, other) => one.n - other.n);
	for (const record of experiments) {
		const state = Experiment.stateOf(records, record);
		if (state.phase === "draft" && !record.ended)
			draft = {
				n: state.n,
				question: state.question,
				...(state.open ? { open: state.open } : {}),
			};
		const [first] = casesOf(records, state);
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
			...(state.mandate ? { budget: state.mandate.budget } : {}),
			spent: state.spent,
			...(state.rubrics.length > 1 || state.proposal || state.turnedDown
				? { rubrics: state.rubrics }
				: {}),
			...(state.proposal ? { proposal: state.proposal } : {}),
			...(state.turnedDown ? { turnedDown: state.turnedDown } : {}),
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
	return { nodes: byGraph, ...(draft ? { draft } : {}) };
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

function estimateOf(
	records: Records,
	cases: CaseRecord[],
	versions: WizardVersion[],
	state: ExperimentState,
): SpendEstimate | undefined {
	const tuning = cases.filter((each) => each.tag === state.cases?.tuning.tag);
	if (!tuning.length || !versions.length) return undefined;
	const priced = tuning.map((each) => Replay.estimate(records, each));
	const perSample =
		priced.reduce((sum, each) => sum + each.cost, 0) / priced.length;
	const calls =
		priced.reduce((sum, each) => sum + each.calls, 0) / priced.length;
	// the original's samples already held are reused, not sent again; once started nothing waits to be sent
	const sent = versions.filter(
		(each) => state.phase === "draft" && !(each.original && each.reused),
	);
	const samples = tuning.length * sent.length * ESTIMATE_N;
	return {
		perSample,
		calls,
		n: ESTIMATE_N,
		samples,
		total: perSample * samples,
		perVersion: perSample * tuning.length * ESTIMATE_N,
	};
}

function wizardVersionsOf(
	records: Records,
	state: ExperimentState,
): WizardVersion[] {
	const names = state.versions?.map((each) => each.name) ?? [];
	// before the versions step is set, every version there is on disk (the wizard's default; a missing one is never offered)
	const shown = names.length
		? names.flatMap((name) => records.versions.get(name) ?? [])
		: Versions.present(records).sort(
				(one, other) => Number(other.original) - Number(one.original),
			);
	return shown.map((version) => ({
		name: version.name,
		ref: version.ref,
		commit: version.commit,
		...(version.why ? { why: version.why } : {}),
		original: version.original,
		changes: version.changes,
		...(version.original && state.samples.reused
			? { reused: state.samples.reused }
			: {}),
	}));
}

/** `GET /api/experiments/:n/wizard`: `WizardView`, an experiment as its start wizard shows it. */
export function wizardResponse(
	records: Records,
	folder: string,
	n: string | undefined,
): Response {
	const state = Experiment.numbered(records, Number(n));
	if (!state) return missing(`no experiment ${n}`);
	const cases = casesOf(records, state);
	const [first] = cases;
	const versions = wizardVersionsOf(records, state);
	const estimate = estimateOf(records, cases, versions, state);
	const view: WizardView = {
		experiment: state,
		...(first ? { node: { name: first.node, graph: first.graph } } : {}),
		cases: cases.map(
			(each): WizardCase => ({
				name: each.name,
				node: each.node,
				namespace: each.namespace,
				sourceRun: each.sourceRun,
				calls: each.calls,
				set: each.tag === state.cases?.test?.tag ? "test" : "tuning",
			}),
		),
		recordings: new Set(cases.map((each) => each.sourceRun)).size,
		versions,
		setup: Versions.setupOf(folder),
		...(estimate ? { estimate } : {}),
	};
	return Response.json(view);
}
