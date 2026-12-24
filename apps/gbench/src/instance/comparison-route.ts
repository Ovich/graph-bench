// The page's reads of a comparison, a pair of it, a sample and a version's code (node-replay T11): the records as they
// stand, composed here from compare/, experiment/ and versions/; no judge file, reader or check is run on a page read
// (AGENTS.md rule 0f), the instance's watch reads the judges' answers in.
import {
	type CaseSummary,
	type ComparedVersion,
	type ComparisonDetail,
	type ComparisonState,
	type ExperimentState,
	type PairDetail,
	type PairRow,
	type RubricCriterion,
	type SampleCallView,
	type SampleRun,
	type SampleView,
	standingWordOf,
	type VersionDiff,
} from "@graph-bench/contracts";
import { Cases, casesRecorded } from "../cases";
import {
	Compare,
	caseSummariesOf,
	judgesOf,
	pairAnswersOf,
	pairRowsOf,
	readTextsOf,
} from "../compare";
import { Experiment } from "../experiment";
import type {
	ComparisonRecord,
	DrawnPair,
	Records,
	SampleCallRecord,
	SampleRecord,
} from "../records";
import { Versions } from "../versions";

/** A comparison's cases in the order they were recorded, not the draw's, which goes by name, each with where that was. */
const asRecorded = (
	records: Records,
	experiment: number,
	cases: CaseSummary[],
): CaseSummary[] => {
	const inOrder = Experiment.casesUsed(records, experiment);
	const at = new Map(inOrder.map((name, index) => [name, index]));
	const rank = (name: string) => at.get(name) ?? inOrder.length;
	const places = casesRecorded(
		records,
		Cases.named(
			records,
			cases.map((each) => each.case),
		),
	);
	return cases
		.map((each) => {
			const recorded = places.get(each.case);
			return recorded ? { ...each, recorded } : each;
		})
		.sort((one, other) => rank(one.case) - rank(other.case));
};

const missing = (what: string) => new Response(what, { status: 404 });

const numberOf = (text: unknown): number | undefined => {
	const value = typeof text === "number" ? text : undefined;
	return value !== undefined && Number.isFinite(value) ? value : undefined;
};

/** The input and output tokens a call's usage says, whichever form it was kept in. */
function tokensOf(usage: unknown): { input?: number; output?: number } {
	const said = (usage ?? {}) as Record<string, unknown>;
	const input = numberOf(said.input) ?? numberOf(said.input_tokens);
	const output = numberOf(said.output) ?? numberOf(said.output_tokens);
	return {
		...(input === undefined ? {} : { input }),
		...(output === undefined ? {} : { output }),
	};
}

const callViewOf = (call: SampleCallRecord): SampleCallView => ({
	node: call.node,
	...(call.label ? { label: call.label } : {}),
	...(call.model ? { model: call.model } : {}),
	...(call.effort ? { effort: call.effort } : {}),
	cost: call.cost,
	cache: call.cache,
	...tokensOf(call.usage),
	...(call.request === undefined ? {} : { request: call.request }),
});

export const sampleViewOf = (sample: SampleRecord): SampleView => ({
	id: sample.id,
	case: sample.caseName,
	version: sample.version,
	commit: sample.commit,
	...(sample.through ? { through: sample.through } : {}),
	nodes: sample.nodes,
	calls: sample.calls.map(callViewOf),
	cost: sample.cost,
	cache: sample.cache,
	ms: sample.ms,
	...(sample.failed ? { failed: sample.failed } : {}),
	...(sample.store ? { store: sample.store } : {}),
	at: sample.at,
});

/** The commit a version of the experiment is, and the original's it is measured from, whatever is pinned since. */
const commitsOf = ({ versions }: ExperimentState, name: string) => ({
	commit: versions.find((each) => each.name === name)?.commit,
	original: versions.find((each) => each.original)?.commit,
});

function versionOf(
	records: Records,
	experiment: ExperimentState,
	name: string,
): ComparedVersion | undefined {
	const version = records.versions.get(name);
	const { commit = version?.commit ?? "", original } = commitsOf(
		experiment,
		name,
	);
	return version
		? {
				name: version.name,
				ref: version.ref,
				commit,
				...(version.why ? { why: version.why } : {}),
				original: version.original,
				changes:
					version.original || !original
						? []
						: Versions.changesBetween(records.project.folder, original, commit),
			}
		: undefined;
}

/** The model and effort most of these calls were sent with. */
function sentWithOf(
	calls: readonly SampleCallRecord[],
): ComparisonDetail["sentWith"] {
	const counts = new Map<
		string,
		{ model: string; effort?: string; n: number }
	>();
	for (const call of calls) {
		if (!call.model) continue;
		const key = `${call.model}\n${call.effort ?? ""}`;
		const held = counts.get(key) ?? {
			model: call.model,
			...(call.effort ? { effort: call.effort } : {}),
			n: 0,
		};
		counts.set(key, { ...held, n: held.n + 1 });
	}
	const [most] = [...counts.values()].sort((one, other) => other.n - one.n);
	return most
		? { model: most.model, ...(most.effort ? { effort: most.effort } : {}) }
		: undefined;
}

/** What the two sides are, whatever was judged of them: their code, the step, what their calls were sent with. */
function sidesOf(
	records: Records,
	experiment: ExperimentState,
	of: { a: string; b: string },
	first?: { case: string; a?: string; b?: string },
) {
	const [a, b] = [of.a, of.b].map((name) =>
		versionOf(records, experiment, name),
	);
	const found = records.cases.get(first?.case ?? "");
	const sentWith = sentWithOf(
		(first ? [first.a, first.b] : []).flatMap(
			(id) => records.samples.get(id ?? "")?.calls ?? [],
		),
	);
	return {
		a: of.a,
		b: of.b,
		experiment,
		versions: { ...(a ? { a } : {}), ...(b ? { b } : {}) },
		...(found ? { node: { name: found.node, graph: found.graph } } : {}),
		...(sentWith ? { sentWith } : {}),
	} satisfies Partial<ComparisonDetail>;
}

/** What could still hide under a question that must not worsen, where its cases settled nothing. */
const couldHideIn = ({
	verdicts,
	confidence,
}: ComparisonState): Record<string, number> =>
	Object.fromEntries(
		verdicts
			.filter(
				(verdict) =>
					verdict.guardrail &&
					verdict.standing === "no clear difference" &&
					standingWordOf(verdict) !== "worse",
			)
			.map((verdict) => [
				verdict.reading,
				Compare.doubtOf(verdict, confidence).couldHide,
			]),
	);

type Replays = { id: string; case: string; a?: string; b?: string };

/** The original's replays as rows: two judged against each other with the judges' answers, one left over with none. */
function rowsOfOriginal(
	records: Records,
	n: number,
	original: string,
): PairRow[] {
	const rowsIn = new Map<number, PairRow[]>();
	const readingsOn = (comparison: ComparisonRecord, pair: string) => {
		const rows = rowsIn.get(comparison.n) ?? pairRowsOf(records, comparison);
		rowsIn.set(comparison.n, rows);
		return rows.find(({ id }) => id === pair)?.readings ?? [];
	};
	return Experiment.originalReplaysOf(records, n, original).map(
		({ id, case: name, a, replays, judgedIn }) => ({
			id,
			case: name,
			...(a ? {} : { toReplay: true as const }),
			replays,
			readings: judgedIn
				? readingsOn(judgedIn.comparison, judgedIn.pair.id)
				: [],
		}),
	);
}

/** Pairs no judge has read, as rows: those with a replay still to come say so. */
const rowsToRead = (
	pairs: readonly Replays[],
	criteria: readonly RubricCriterion[],
): PairRow[] =>
	pairs.map((each) => ({
		id: each.id,
		case: each.case,
		...(each.a && each.b ? {} : { toReplay: true as const }),
		readings: criteria.map(({ name, grader }) => ({
			reading: name,
			grader,
			pending: true as const,
		})),
	}));

/** `GET /api/comparisons/:n`: `ComparisonDetail`. */
export function comparisonDetailResponse(
	records: Records,
	n: string | undefined,
): Response {
	const record = records.comparisons.get(Number(n));
	const comparison = Compare.stateOf(records, Number(n));
	if (!record || !comparison) return missing(`no comparison ${n}`);
	const experiment = Experiment.numbered(records, record.setup.experiment);
	if (!experiment)
		return missing(`no experiment ${record.setup.experiment} for compare:${n}`);
	const since = Experiment.pairsSince(records, record);
	// a wave at work: the cases are those of the version by now, not the judged ones alone
	const asked = since.length
		? Experiment.replaysOf(records, record.setup.experiment, record.setup.b)
		: undefined;
	const pairs = [
		...pairRowsOf(records, record),
		...rowsToRead(since, record.setup.criteria),
	];
	const firstAsked = comparison.verdicts
		.map(({ reading }) => reading)
		.filter(Experiment.isFirstAsked);
	const detail: ComparisonDetail = {
		...sidesOf(records, experiment, record.setup, record.setup.pairs[0]),
		comparison,
		judges: judgesOf(records, record),
		pairs,
		cases: asRecorded(
			records,
			record.setup.experiment,
			caseSummariesOf(
				pairs,
				comparison.verdicts,
				record.setup.threads,
				asked?.picked ?? record.setup.picked,
			),
		),
		conversations: asked?.conversations ?? comparison.threads,
		couldHide: couldHideIn(comparison),
		...(firstAsked.length ? { firstAsked } : {}),
	};
	return Response.json(detail);
}

const pairResponse = (
	records: Records,
	pair: Replays,
	judged: Pick<PairDetail, "judgements" | "read" | "reader" | "finalReader">,
): Response => {
	const [a, b] = [pair.a, pair.b].map((id) => records.samples.get(id ?? ""));
	const detail: PairDetail = {
		id: pair.id,
		case: pair.case,
		sources: (a ?? b)?.sources ?? records.cases.get(pair.case)?.input ?? null,
		...(a ? { a: sampleViewOf(a) } : {}),
		...(b ? { b: sampleViewOf(b) } : {}),
		...judged,
	};
	return Response.json(detail);
};

/** The project's readers the judges read a pair through, at the case's own step and at the one its replays ran on to. */
function readersOf(
	records: Records,
	criteria: readonly RubricCriterion[],
	pair: { case: string; a?: string; b?: string },
): Pick<PairDetail, "reader" | "finalReader"> {
	const readerAt = (step: string | undefined) =>
		criteria.find(
			(each) => each.reader && step !== undefined && each.nodes.includes(step),
		)?.reader;
	const reader = readerAt(records.cases.get(pair.case)?.node);
	const finalReader = readerAt(
		records.samples.get(pair.b ?? pair.a ?? "")?.through,
	);
	return {
		...(reader ? { reader } : {}),
		...(finalReader ? { finalReader } : {}),
	};
}

/** What a comparison's judges read of a pair of it, and said of it. */
const judgedOn = (
	records: Records,
	record: ComparisonRecord,
	pair: DrawnPair,
) => ({
	judgements: pairAnswersOf(records, record, pair.id) ?? [],
	read: {
		a: readTextsOf(record.setup, pair.a),
		b: readTextsOf(record.setup, pair.b),
	},
	...readersOf(records, record.setup.criteria, pair),
});

/** `GET /api/comparisons/:n/pairs/:pair`: `PairDetail`. */
export function pairDetailResponse(
	records: Records,
	n: string | undefined,
	pairId: string | undefined,
): Response {
	const record = records.comparisons.get(Number(n));
	const pair = record?.setup.pairs.find((each) => each.id === pairId);
	const since = record && Experiment.pairsSince(records, record);
	const asked = since?.find((each) => each.id === pairId);
	if (record && !pair && asked)
		return pairResponse(records, asked, {
			judgements: [],
			...readersOf(records, record.setup.criteria, asked),
		});
	if (!record || !pair) return missing(`no pair ${pairId} in compare:${n}`);
	return pairResponse(records, pair, judgedOn(records, record, pair));
}

/**
 * `GET /api/experiments/:n/versions/:version`: `ComparisonDetail`, its replays beside those of what it is judged against,
 * nothing judged; the original's alone, with its `comparison` against itself and the pairs it was judged on once it has one.
 */
export function versionReplaysResponse(
	records: Records,
	n: string | undefined,
	version: string | undefined,
): Response {
	const experiment = Experiment.numbered(records, Number(n));
	const replays = Experiment.replaysOf(records, Number(n), version ?? "");
	if (!experiment || !replays)
		return missing(`no replay of ${version} in exp:${n}`);
	const { against, pairs, conversations, picked } = replays;
	const isAlone = against === version;
	const rows = isAlone
		? rowsOfOriginal(records, Number(n), against)
		: rowsToRead(pairs, experiment.rubric.criteria);
	const comparison = isAlone
		? Experiment.itself(records, Number(n))
		: undefined;
	const detail: ComparisonDetail = {
		...sidesOf(
			records,
			experiment,
			{ a: against, b: version ?? "" },
			pairs.find(({ a, b }) => b ?? (isAlone && a)) ?? pairs[0],
		),
		...(comparison ? { comparison } : {}),
		pairs: rows,
		cases: asRecorded(
			records,
			Number(n),
			caseSummariesOf(rows, comparison?.verdicts ?? [], undefined, picked),
		),
		conversations,
	};
	return Response.json(detail);
}

/** `GET /api/experiments/:n/versions/:version/pairs/:pair`: `PairDetail`, two outputs no judge has read; of the original, one, or two judged against each other. */
export function replayPairResponse(
	records: Records,
	n: string | undefined,
	version: string | undefined,
	pairId: string | undefined,
): Response {
	const experiment = Experiment.numbered(records, Number(n));
	const judged = experiment?.versions.some(
		(each) => each.original && each.name === version,
	)
		? Experiment.originalReplaysOf(records, Number(n), version ?? "").find(
				(each) => each.id === pairId,
			)
		: undefined;
	if (judged?.judgedIn) {
		const { comparison, pair } = judged.judgedIn;
		return pairResponse(records, judged, judgedOn(records, comparison, pair));
	}
	const pair = Experiment.replaysOf(
		records,
		Number(n),
		version ?? "",
	)?.pairs.find((each) => each.id === pairId);
	return pair && experiment
		? pairResponse(records, pair, {
				judgements: [],
				...readersOf(records, experiment.rubric.criteria, pair),
			})
		: missing(`no replay ${pairId} of ${version} in exp:${n}`);
}

/** `GET /api/samples?id=<sample id>`: `SampleRun`. */
export function sampleRunResponse(records: Records, url: URL): Response {
	const id = url.searchParams.get("id") ?? "";
	const sample = records.samples.get(id);
	if (!sample) return missing(`no sample ${id}`);
	const found = records.cases.get(sample.caseName);
	const run: SampleRun = {
		sample: sampleViewOf(sample),
		node: found?.node ?? sample.nodes[0]?.node ?? "",
		graph: found?.graph ?? "",
		sourceRun: found?.sourceRun ?? "",
	};
	return Response.json(run);
}

/** `GET /api/experiments/:n/versions/:version/diff`: `VersionDiff`, its code against the experiment's own original. */
export function versionDiffResponse(
	records: Records,
	n: string | undefined,
	version: string | undefined,
): Response {
	const experiment = Experiment.numbered(records, Number(n));
	const { commit, original } = experiment
		? commitsOf(experiment, version ?? "")
		: {};
	if (!commit || !original) return missing(`no version ${version} in exp:${n}`);
	const diff: VersionDiff = Versions.diffBetween(
		records.project.folder,
		original,
		commit,
	);
	return Response.json(diff);
}
