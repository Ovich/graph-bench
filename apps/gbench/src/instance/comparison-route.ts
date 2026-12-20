// The page's reads of a comparison, a pair of it, a sample and a version's code (node-replay T11): the records as they
// stand, composed here from compare/, experiment/ and versions/; no judge file, reader or check is run on a page read
// (AGENTS.md rule 0f), the instance's watch reads the judges' answers in.
import type {
	ComparedVersion,
	ComparisonDetail,
	ExperimentState,
	PairDetail,
	SampleCallView,
	SampleRun,
	SampleView,
	VersionStanding,
} from "@graph-bench/contracts";
import {
	Compare,
	caseSummariesOf,
	judgesOf,
	pairAnswersOf,
	pairRowsOf,
	readingTalliesOf,
	readTextsOf,
} from "../compare";
import { Experiment } from "../experiment";
import type { Records, SampleCallRecord, SampleRecord } from "../records";
import { Versions } from "../versions";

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
	at: sample.at,
});

function versionOf(
	records: Records,
	name: string,
): ComparedVersion | undefined {
	const version = records.versions.get(name);
	return version
		? {
				name: version.name,
				ref: version.ref,
				commit: version.commit,
				...(version.why ? { why: version.why } : {}),
				original: version.original,
				changes: version.changes,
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

/** What a kept version read worse on or breached, where it was decided and where it was confirmed. */
function worseOf(
	records: Records,
	{ decisions, keeps }: ExperimentState,
	version: string,
): VersionStanding["worse"] {
	if (!keeps.some((each) => each.version === version)) return [];
	const its = decisions.filter((each) => each.version === version);
	return its
		.slice(its.findLastIndex((each) => each.kind === "keep"))
		.flatMap(({ kind, onTuning, comparison = 0 }) => {
			const isTuning = kind === "keep";
			const on = onTuning ? "fresh samples" : "test set";
			return (Compare.stateOf(records, comparison)?.verdicts ?? [])
				.filter(
					(each) => each.standing === "worse" || each.guardrail === "breached",
				)
				.map(({ reading }) => ({
					reading,
					on: isTuning ? "tuning cases" : on,
				}));
		});
}

const standingsOf = (
	records: Records,
	experiment: ExperimentState,
): VersionStanding[] =>
	(experiment.versions ?? []).map(({ name, original }) => {
		const resting = original
			? undefined
			: Experiment.againstOriginal(records, experiment, name);
		const why = records.versions.get(name)?.why;
		return {
			name,
			...(why ? { why } : {}),
			verdicts: Compare.stateOf(records, resting?.n ?? 0)?.verdicts ?? [],
			worse: worseOf(records, experiment, name),
		};
	});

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
	const [firstPair] = record.setup.pairs;
	const firstCase = records.cases.get(firstPair?.case ?? "");
	const firstSamples = firstPair
		? [firstPair.a, firstPair.b].flatMap((id) => records.samples.get(id) ?? [])
		: [];
	const sentWith = sentWithOf(firstSamples.flatMap((each) => each.calls));
	const pairs = pairRowsOf(records, record);
	const detail: ComparisonDetail = {
		comparison,
		experiment,
		versions: {
			...(versionOf(records, record.setup.a)
				? { a: versionOf(records, record.setup.a) }
				: {}),
			...(versionOf(records, record.setup.b)
				? { b: versionOf(records, record.setup.b) }
				: {}),
		},
		...(firstCase
			? { node: { name: firstCase.node, graph: firstCase.graph } }
			: {}),
		standings: standingsOf(records, experiment),
		judges: judgesOf(records, record),
		siblings: records.comparisons
			.of(record.setup.experiment)
			.map((each) => ({
				n: each.n,
				a: each.setup.a,
				b: each.setup.b,
				at: each.at,
			}))
			.sort((one, other) => other.n - one.n),
		...(sentWith ? { sentWith } : {}),
		pairs,
		cases: caseSummariesOf(pairs, comparison.verdicts),
		tallies: readingTalliesOf(pairs),
	};
	return Response.json(detail);
}

/** `GET /api/comparisons/:n/pairs/:pair`: `PairDetail`. */
export function pairDetailResponse(
	records: Records,
	n: string | undefined,
	pairId: string | undefined,
): Response {
	const record = records.comparisons.get(Number(n));
	const pair = record?.setup.pairs.find((each) => each.id === pairId);
	const judgements =
		record && pairId ? pairAnswersOf(records, record, pairId) : undefined;
	if (!record || !pair || !judgements)
		return missing(`no pair ${pairId} in compare:${n}`);
	const a = records.samples.get(pair.a);
	const b = records.samples.get(pair.b);
	const step = records.cases.get(pair.case)?.node ?? "";
	const { criteria } = record.setup;
	const reader =
		record.setup.reader ??
		criteria.find((each) => each.reader && each.nodes.includes(step))?.reader;
	const detail: PairDetail = {
		id: pair.id,
		case: pair.case,
		sources: (a ?? b)?.sources ?? null,
		...(a ? { a: sampleViewOf(a) } : {}),
		...(b ? { b: sampleViewOf(b) } : {}),
		...(record.setup.readTexts
			? {
					read: {
						a: readTextsOf(record.setup, pair.a),
						b: readTextsOf(record.setup, pair.b),
					},
				}
			: {}),
		...(reader ? { reader } : {}),
		judgements,
	};
	return Response.json(detail);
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

/** `GET /api/versions/:name/diff`: `VersionDiff`, `git diff` against the original's commit. */
export function versionDiffResponse(
	records: Records,
	name: string | undefined,
): Response {
	const diff = Versions.diffOf(records, name ?? "");
	return diff ? Response.json(diff) : missing(`no version ${name}`);
}
