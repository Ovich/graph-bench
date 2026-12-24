// The page's reads of the experiments and of what one is made of, on the records as they stand. The overview is worked out
// once per change and kept (AGENTS.md rule 0f: a page open never slows a command).
import type {
	ExperimentsOverview,
	SetupCase,
	SetupView,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { Experiment, type ExperimentShown, Overview } from "../experiment";
import { Recording } from "../recording";
import type { Records } from "../records";

const missing = (what: string) => new Response(what, { status: 404 });

/** The experiments as last worked out, and the mark of their own tables they were worked out at (G-2). */
let keptExperiments:
	| { mark: string; experiments: ExperimentShown[] }
	| undefined;

/**
 * `GET /api/experiments`: `ExperimentsOverview`. The experiments worked out again only when their own tables moved or a
 * line's work did (G-2: a recording's writes never); their conversations, the setups and the pool, which a recording moves,
 * read apart.
 */
export function experimentsOverviewResponse(records: Records): Response {
	const mark = Overview.experimentsMarkOf(records);
	if (keptExperiments?.mark !== mark)
		keptExperiments = {
			mark,
			experiments: inOwnNumbers(records, Overview.experimentsOf(records)),
		};
	const setups = Overview.setupsOf(records);
	// store-capture §3a: the pool, one row per served graph, beside the experiments
	const pool = Recording.poolGraphsOf(records);
	return Response.json({
		experiments: Overview.withConversations(
			records,
			keptExperiments.experiments,
		),
		...(setups.length ? { setups } : {}),
		...(pool.length ? { pool } : {}),
	} satisfies ExperimentsOverview);
}

/** Each experiment with its versions in its own numbering (T16). */
const inOwnNumbers = (
	records: Records,
	experiments: readonly ExperimentShown[],
): ExperimentShown[] =>
	experiments.map((each) =>
		JSON.parse(
			Experiment.versionNumbers(records, each.n).shown(JSON.stringify(each)),
		),
	);

/** `GET /api/experiments/:n/setup`: `SetupView`, what an experiment is made of. */
export function setupResponse(
	records: Records,
	n: string | undefined,
): Response {
	const record = records.experiments.get(Number(n));
	if (!record) return missing(`no experiment ${n}`);
	const state = Experiment.stateOf(records, record);
	const cases = Cases.named(records, Experiment.casesDrawn(record.setup));
	const [first] = cases;
	const view: SetupView = {
		experiment: state,
		...(first ? { node: { name: first.node, graph: first.graph } } : {}),
		cases: cases.map(
			(found): SetupCase => ({
				name: found.name,
				node: found.node,
				namespace: found.namespace,
				sourceRun: found.sourceRun,
				calls: found.calls,
			}),
		),
		recordings: new Set(cases.map(({ sourceRun }) => sourceRun)).size,
	};
	return Response.json(view);
}
