// The page's reads of the experiments and of what one is made of, on the records as they stand. The overview is worked out
// once per change and kept (AGENTS.md rule 0f: a page open never slows a command).
import type {
	ExperimentsOverview,
	SetupCase,
	SetupView,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { Experiment, Overview } from "../experiment";
import { Recording } from "../recording";
import type { ExperimentRecord, Records } from "../records";

const missing = (what: string) => new Response(what, { status: 404 });

/** An experiment's cases, those worked on first. */
function casesOf(records: Records, { setup }: ExperimentRecord) {
	const side = (set: "tuning" | "test") =>
		Cases.named(records, setup.cases[set] ?? []).map((found) => ({
			found,
			set,
		}));
	return [...side("tuning"), ...side("test")];
}

/** The overview as last worked out, and the records' change mark it was worked out at. */
let keptOverview: { mark: string; overview: ExperimentsOverview } | undefined;

/** `GET /api/experiments`: `ExperimentsOverview`, worked out again only when the records changed. */
export function experimentsOverviewResponse(records: Records): Response {
	const mark = Overview.markOf(records);
	if (keptOverview?.mark !== mark) {
		// store-capture §3a: the pool, one row per served graph, beside the experiments
		const pool = Recording.poolGraphsOf(records);
		keptOverview = {
			mark,
			overview: inOwnNumbers(records, {
				...Overview.of(records),
				...(pool.length ? { pool } : {}),
			}),
		};
	}
	return Response.json(keptOverview.overview);
}

/** Each experiment of the overview with its versions in its own numbering (T16). */
function inOwnNumbers(records: Records, overview: ExperimentsOverview) {
	return {
		...overview,
		experiments: overview.experiments.map((each) =>
			JSON.parse(
				Experiment.versionNumbers(records, each.n).shown(JSON.stringify(each)),
			),
		),
	};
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
	};
	return Response.json(view);
}
