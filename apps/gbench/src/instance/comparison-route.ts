// The page's reads of a comparison, a pair of it, a sample and a version's code (node-replay T11): the records as they
// stand, composed here from compare/, experiment/ and versions/; no judge file or check is run on a page read, the
// instance's watch reads the judges' answers in. A pair opened alone is read through the project's reader where no judge
// read it so, aside from the bench's own work, and kept: no command waits for it (AGENTS.md rule 0f).
import type {
	CaseSummary,
	ComparedVersion,
	ComparisonDetail,
	ComparisonState,
	ExperimentState,
	PairDetail,
	PairRow,
	ReadText,
	RubricCriterion,
	SampleCallView,
	SampleRun,
	SampleView,
	VersionDiff,
} from "@graph-bench/contracts";
import { Cases, casePlaceOf, casesRecorded } from "../cases";
import {
	aloneRowsOf,
	Compare,
	caseSummariesOf,
	judgesOf,
	pairAnswersOf,
	pairRowsOf,
	readableReplayOf,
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

/** A comparison's cases in the order the experiment lists them, each with where it was recorded. */
const asListed = (
	records: Records,
	n: number,
	cases: CaseSummary[],
): CaseSummary[] => {
	const byName = new Map(cases.map((each) => [each.case, each]));
	const names = [...byName.keys()];
	const places = casesRecorded(
		records,
		Cases.named(records, n, names).map(casePlaceOf),
	);
	return Experiment.casesAsListed(records, n, names).flatMap((name) => {
		const summary = byName.get(name);
		const recorded = places.get(name);
		return summary ? { ...summary, ...(recorded ? { recorded } : {}) } : [];
	});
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
	const found = records.cases.get(experiment.n, first?.case ?? "");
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

const untriedField = (
	records: Records,
	n: number,
	version: string,
): Pick<ComparisonDetail, "untried"> => {
	const untried = Experiment.untriedOf(records, n, version);
	return untried.length ? { untried } : {};
};

/** What could still hide under a question that must not worsen, where its cases settled nothing. */
const couldHideIn = ({ verdicts }: ComparisonState): Record<string, number> =>
	Object.fromEntries(
		verdicts
			.filter(
				({ guardrail, standing }) =>
					guardrail && standing === "no clear difference",
			)
			.map((verdict) => [verdict.reading, Compare.couldHideOf(verdict)]),
	);

type Replays = {
	id: string;
	case: string;
	a?: string;
	b?: string;
	onLaterRubric?: true;
};

/** The original's cases, those no line asked for yet too: every one with a run, in the list's order. */
function casesOfOriginal(
	records: Records,
	n: number,
	summaries: readonly CaseSummary[],
): CaseSummary[] {
	const byName = new Map(summaries.map((each) => [each.case, each]));
	return Experiment.casesSoFar(records, n).map((each) => ({
		pairs: 0,
		deltas: [],
		spread: { value: 0 },
		unstable: false,
		...byName.get(each.case),
		...each,
	}));
}

/** The original's replays as rows: two against each other with the judges' answers, or each to come; one left over with those on it alone. */
function rowsOfOriginal(
	records: Records,
	n: number,
	original: string,
	criteria: readonly RubricCriterion[],
): PairRow[] {
	const rowsIn = new Map<number, PairRow[]>();
	const readingsOn = (comparison: ComparisonRecord, pair: string) => {
		const rows = rowsIn.get(comparison.n) ?? [
			...pairRowsOf(records, comparison),
			...aloneRowsOf(records, comparison),
		];
		rowsIn.set(comparison.n, rows);
		return rows.find(({ id }) => id === pair)?.readings ?? [];
	};
	const its = Experiment.originalReplaysOf(records, n, original);
	const onceOnly = new Set(
		[...Map.groupBy(its, (each) => each.case)].flatMap(([name, held]) =>
			held.some(({ replays }) => replays.length > 1) ? [] : [name],
		),
	);
	const judgedByPair = new Map<number, Map<string, boolean[]>>();
	/** Of its two replays, whether each is judged: counted as the judging's own count does. */
	const areJudged = (comparison: ComparisonRecord, pair: string) => {
		const held =
			judgedByPair.get(comparison.n) ??
			new Map(
				[
					...Map.groupBy(
						Compare.replaysJudged(records, comparison),
						(each) => each.pair,
					),
				].map(([of, two]) => [of, two.map(({ isJudged }) => isJudged)]),
			);
		judgedByPair.set(comparison.n, held);
		return held.get(pair) ?? [];
	};
	const isOne = (two: readonly boolean[]) =>
		two.length === 2 && two[0] !== two[1];
	return its.map(({ id, case: name, a, b, replays, judgedIn }) => {
		const isAlone = replays.length === 1;
		const isOneIn = !isAlone && isOne([Boolean(a), Boolean(b)]);
		const isOneJudged =
			judgedIn && isOne(areJudged(judgedIn.comparison, judgedIn.pair.id));
		return {
			id,
			case: name,
			...(a && (b || isAlone) ? {} : { toReplay: true as const }),
			replays,
			...(isOneIn
				? { oneOfTwo: "in" as const }
				: isOneJudged
					? { oneOfTwo: "judged" as const }
					: {}),
			readings: judgedIn
				? readingsOn(judgedIn.comparison, judgedIn.pair.id)
				: onceOnly.has(name)
					? []
					: readingsToCome(criteria, isAlone),
		};
	});
}

/** Side by side, a replay with no other beside it will never be asked. */
const readingsToCome = (
	criteria: readonly RubricCriterion[],
	isAlone = false,
) =>
	criteria.map(({ name, grader }) => ({
		reading: name,
		grader,
		...(isAlone && grader === "pairwise" ? {} : { pending: true as const }),
	}));

/** Pairs no judge has read, as rows: those with a replay still to come say so. */
const rowsToRead = (
	pairs: readonly Replays[],
	criteria: readonly RubricCriterion[],
): PairRow[] =>
	pairs.map((each) => ({
		id: each.id,
		case: each.case,
		...(each.a && each.b ? {} : { toReplay: true as const }),
		...(each.onLaterRubric ? { onLaterRubric: true as const } : {}),
		readings: each.onLaterRubric ? [] : readingsToCome(criteria),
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
	const asked = since.some((each) => !each.onLaterRubric)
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
		cases: asListed(
			records,
			experiment.n,
			caseSummariesOf(
				pairs,
				comparison.verdicts,
				record.setup.threads,
				asked?.picked ?? record.setup.picked,
			),
		),
		...untriedField(records, record.setup.experiment, record.setup.b),
		conversations: asked?.conversations ?? comparison.threads,
		couldHide: couldHideIn(comparison),
		...(firstAsked.length ? { firstAsked } : {}),
	};
	return Response.json(detail);
}

const pairResponse = async (
	records: Records,
	experiment: number,
	criteria: readonly RubricCriterion[],
	pair: Replays,
	judged: Pick<PairDetail, "judgements"> & {
		readByJudges?: { a: ReadText[]; b: ReadText[] };
	},
): Promise<Response> => {
	const [a, b] = [pair.a, pair.b].map((id) => records.samples.get(id ?? ""));
	const readableOn = (sample: SampleRecord | undefined, side: "a" | "b") =>
		readableReplayOf(
			records,
			experiment,
			criteria,
			sample,
			judged.readByJudges?.[side],
		);
	const read = { a: await readableOn(a, "a"), b: await readableOn(b, "b") };
	const detail: PairDetail = {
		id: pair.id,
		case: pair.case,
		sources:
			(a ?? b)?.sources ??
			records.cases.get(experiment, pair.case)?.input ??
			null,
		...(a ? { a: sampleViewOf(a) } : {}),
		...(b ? { b: sampleViewOf(b) } : {}),
		judgements: judged.judgements,
		// each side as it is read, judged or not (F19): one text to compare line by line, never cut here
		...(judged.readByJudges || read.a.length || read.b.length ? { read } : {}),
		...readersOf(records, experiment, criteria, pair),
	};
	return Response.json(detail);
};

const unjudgedPairResponse = (
	records: Records,
	{ n, rubric }: ExperimentState,
	pair: Replays,
): Promise<Response> =>
	pairResponse(records, n, rubric.criteria, pair, { judgements: [] });

/** The project's readers the judges read a pair through, at the case's own step and at the one its replays ran on to. */
function readersOf(
	records: Records,
	n: number,
	criteria: readonly RubricCriterion[],
	pair: { case: string; a?: string; b?: string },
): Pick<PairDetail, "reader" | "finalReader"> {
	const readerAt = (step: string | undefined) =>
		criteria.find(
			(each) => each.reader && step !== undefined && each.nodes.includes(step),
		)?.reader;
	const reader = readerAt(records.cases.get(n, pair.case)?.node);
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
	pair: Pick<DrawnPair, "id" | "a"> & { b?: string },
) => ({
	judgements: pairAnswersOf(records, record, pair.id) ?? [],
	readByJudges: {
		a: readTextsOf(record.setup, pair.a),
		b: pair.b ? readTextsOf(record.setup, pair.b) : [],
	},
});

/** `GET /api/comparisons/:n/pairs/:pair`: `PairDetail`. */
export async function pairDetailResponse(
	records: Records,
	n: string | undefined,
	pairId: string | undefined,
): Promise<Response> {
	const record = records.comparisons.get(Number(n));
	const pair = record?.setup.pairs.find((each) => each.id === pairId);
	const since = record && Experiment.pairsSince(records, record);
	const asked = since?.find((each) => each.id === pairId);
	const of = pair ?? asked;
	if (!record || !of)
		return missing(`compare:${n} compares no two replays named ${pairId}`);
	return pairResponse(
		records,
		record.setup.experiment,
		record.setup.criteria,
		of,
		pair ? judgedOn(records, record, pair) : { judgements: [] },
	);
}

/**
 * `GET /api/experiments/:n/versions/:version`: `ComparisonDetail`, its replays beside those of what it is judged against,
 * nothing judged; the original's against each other, from `start` on, with its `comparison` once it is judged.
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
		? rowsOfOriginal(records, Number(n), against, experiment.rubric.criteria)
		: rowsToRead(pairs, experiment.rubric.criteria);
	const comparison = isAlone
		? Experiment.itself(records, Number(n))
		: undefined;
	const answers = isAlone
		? Experiment.originalAnswersOf(records, Number(n))
		: {};
	const summaries = caseSummariesOf(
		rows,
		comparison?.verdicts ?? [],
		undefined,
		picked,
	);
	const cases = isAlone
		? casesOfOriginal(records, Number(n), summaries)
		: asListed(records, experiment.n, summaries);
	const detail: ComparisonDetail = {
		...sidesOf(
			records,
			experiment,
			{ a: against, b: version ?? "" },
			pairs.find(({ a, b }) => b ?? (isAlone && a)) ?? pairs[0],
		),
		...(comparison ? { comparison } : {}),
		pairs: rows,
		cases,
		...(isAlone ? {} : untriedField(records, Number(n), version ?? "")),
		...(Object.keys(answers).length ? { answers } : {}),
		// the original asked on none yet lists every case recorded, one a conversation
		conversations: isAlone && !rows.length ? cases.length : conversations,
	};
	return Response.json(detail);
}

/** `GET /api/experiments/:n/versions/:version/pairs/:pair`: `PairDetail`, two outputs no judge has read; of the original, two against each other, judged or not, or the one left over. */
export async function replayPairResponse(
	records: Records,
	n: string | undefined,
	version: string | undefined,
	pairId: string | undefined,
): Promise<Response> {
	const experiment = Experiment.numbered(records, Number(n));
	const isOriginal = experiment?.versions.some(
		(each) => each.original && each.name === version,
	);
	if (experiment && isOriginal) {
		const its = Experiment.originalReplaysOf(
			records,
			Number(n),
			version ?? "",
		).find(({ names }) => names.includes(pairId ?? ""));
		if (its?.judgedIn) {
			const { comparison, pair } = its.judgedIn;
			return pairResponse(
				records,
				Number(n),
				comparison.setup.criteria,
				its,
				judgedOn(records, comparison, pair),
			);
		}
		if (its) return unjudgedPairResponse(records, experiment, its);
	}
	const pair = Experiment.replaysOf(
		records,
		Number(n),
		version ?? "",
	)?.pairs.find((each) => each.id === pairId);
	return pair && experiment
		? unjudgedPairResponse(records, experiment, pair)
		: missing(`no replay ${pairId} of ${version} in exp:${n}`);
}

/** `GET /api/samples?id=<sample id>`: `SampleRun`. */
export function sampleRunResponse(records: Records, url: URL): Response {
	const id = url.searchParams.get("id") ?? "";
	const sample = records.samples.get(id);
	if (!sample) return missing(`no replay ${id}`);
	const found = records.cases.get(
		Number(/^exp:(\d+)\//.exec(id)?.[1]),
		sample.caseName,
	);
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
