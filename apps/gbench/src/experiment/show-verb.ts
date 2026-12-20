// `gbench show [<version>[/<case>[/<replay>]]] [--against <version>]`: where the running experiment stands; a version's
// verdict; one case whole. `show exp:<n>` reads any experiment, those from before the file too.
import {
	EXIT,
	standingWordOf,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Compare, judgesOf, labelledOtherwise } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records, SampleRecord } from "../records";
import { Versions, type VersionsAt } from "../versions";
import {
	experimentOfVersion,
	type FiledExperiment,
	isFiled,
	originalIn,
	runningExperiment,
	samplesOf,
	stateOf,
} from "./experiment-state";
import { shortList } from "./plan";
import { rubricLines } from "./rubric-history";
import { caseOf, sampleLines, shownLines } from "./show-case";
import {
	comparisonOf,
	leftText,
	nextOfVerdict,
	pageOf,
	verdictLines,
	verdictOf,
	versionLine,
} from "./verdict";
import { Work } from "./work";
import { nextVersionOn } from "./work-folder";

const EXPERIMENT = /^exp:(\d+)$/;
const versionIn = (typed: string) => typed.split("/")[0] as string;

/** Whether `show` is asked of an experiment: nothing at all, `exp:<n>`, or a version one was tried with. */
export function isExperimentAddress(
	records: Records,
	typed: string | undefined,
): boolean {
	if (!typed || EXPERIMENT.test(typed)) return true;
	const version = versionIn(typed);
	return (
		experimentOfVersion(records, version) !== undefined ||
		records.versions.get(version) !== undefined ||
		records.samples.ofVersion(version).length > 0
	);
}

export function showExperiment(
	context: VerbContext<Records>,
	request: VerbRequest,
): VerbAnswer {
	const { records } = context;
	const [typed] = request.args;
	const n = EXPERIMENT.exec(typed ?? "")?.[1];
	const experiment = n
		? records.experiments.get(Number(n))
		: (runningExperiment(records) ?? records.experiments.list()[0]);
	if (!experiment)
		return refused(context, "show", n ? `no exp:${n}` : "no experiment yet", [
			"gbench start --help",
		]);
	if (!typed || n) return standsAnswer(context, experiment);
	const [version = "", name, replay] = typed.split("/");
	const tried = experimentOfVersion(records, version);
	const against = request.flags.against;
	if (typeof against === "string" && !name)
		return isFiled(tried)
			? againstAnswer(context, tried, version, against)
			: besideAnswer(context, tried, version, against);
	if (!tried) return heldByNone(context, version, name, Number(replay));
	if (name) return caseAnswer(context, tried, version, name, Number(replay));
	return isFiled(tried)
		? versionAnswer(context, tried, version)
		: beforeTheFile(context, tried, version);
}

/** Two versions no file's experiment judged together: their comparison from before the file, or how each is read. */
function besideAnswer(
	context: VerbContext<Records>,
	tried: ExperimentRecord | undefined,
	version: string,
	against: string,
): VerbAnswer {
	const { records } = context;
	const both = [version, against];
	const held = tried
		? records.comparisons
				.of(tried.n)
				.findLast(
					({ setup }) =>
						setup.a !== setup.b &&
						both.includes(setup.a) &&
						both.includes(setup.b),
				)
		: undefined;
	if (held)
		return answerOf(
			context,
			"show",
			`${held.setup.b} against ${held.setup.a}: judged in exp:${held.setup.experiment}, ${BEFORE_THE_FILE}`,
			[`gbench show compare:${held.n}`],
			EXIT.done,
			{ comparison: held.n },
		);
	const read = both.flatMap((each) => {
		const [first] = records.samples.ofVersion(each);
		return first ? [gbenchLine("show", `${each}/${first.caseName}`)] : [];
	});
	return refused(
		context,
		"show",
		`no comparison of ${version} and ${against}${read.length ? `; the replays of ${read.length === 2 ? "each" : "one"} are read case by case` : ", and no replay of either"}`,
		read.length ? read : ["gbench show"],
	);
}

/** A version no experiment holds: its replays there are all the same, made on their own or set aside, each read here. */
function heldByNone(
	context: VerbContext<Records>,
	version: string,
	name: string | undefined,
	replay: number,
): VerbAnswer {
	const { records } = context;
	const heads = records.samples.ofVersion(version);
	const [first] = heads;
	if (!first)
		return refused(
			context,
			"show",
			`${version} was tried in no experiment, and no replay of it is kept`,
			["gbench show"],
		);
	const what = records.versions.get(version)?.why;
	if (!name) {
		const aside = heads.filter(({ isAside }) => isAside).length;
		return answerOf(
			context,
			"show",
			[
				[version, what].filter(Boolean).join(" · "),
				`  no experiment holds it, so no verdict: ${plural(heads.length, "replay")} of it ${heads.length === 1 ? "is" : "are"} kept${aside ? `, ${aside} set aside as failed` : ""}`,
				`  the cases: ${shortList([...new Set(heads.map(({ caseName }) => caseName))])}`,
			].join("\n"),
			[gbenchLine("show", `${version}/${first.caseName}`)],
			EXIT.done,
			{ replays: heads },
		);
	}
	const own = heads.filter(({ caseName }) => caseName === name);
	const at = Number.isNaN(replay) ? 1 : replay;
	const sample = records.samples.get(own[at - 1]?.id ?? "");
	if (!sample)
		return refused(
			context,
			"show",
			`${version} has no replay ${Number.isNaN(replay) ? "" : `${replay} `}of ${name}; its cases: ${shortList([...new Set(heads.map(({ caseName }) => caseName))])}`,
			[gbenchLine("show", version)],
		);
	return answerOf(
		context,
		"show",
		[
			`${version}/${name} · replay ${at} of ${own.length}${sample.aside ? " · set aside" : ""}`,
			...sampleLines(records, sample),
		].join("\n"),
		[gbenchLine("show", version)],
		EXIT.done,
		{ sample },
	);
}

const BEFORE_THE_FILE = "from before an experiment was a file";

/** A version of an experiment from before the file: its replays are kept, and what was said of it stands by number. */
function beforeTheFile(
	context: VerbContext<Records>,
	{ n }: ExperimentRecord,
	version: string,
): VerbAnswer {
	const { records } = context;
	const judged = records.comparisons
		.of(n)
		.findLast(({ setup }) => setup.b === version && !setup.set);
	// those made beside it too: an experiment held only what its rounds sent
	const kept = records.samples.ofVersion(version);
	return answerOf(
		context,
		"show",
		[
			[version, records.versions.get(version)?.why].filter(Boolean).join(" · "),
			`  of exp:${n}, ${BEFORE_THE_FILE}`,
			`  ${keptText(version, kept)}`,
			...(judged
				? [`  its verdict against ${judged.setup.a}: compare:${judged.n}`]
				: ["  no verdict"]),
		].join("\n"),
		[
			judged
				? `gbench show compare:${judged.n}`
				: gbenchLine("show", `${version}/${kept[0]?.caseName ?? ""}`),
		],
		EXIT.done,
	);
}

/** `36 replays kept; one is read with gbench show v3/r4`. */
function keptText(
	version: string,
	samples: readonly Pick<SampleRecord, "caseName">[],
): string {
	const [first] = samples;
	return `${plural(samples.length, "replay")} kept${first ? `; one is read with ${gbenchLine("show", `${version}/${first.caseName}`)}` : ""}`;
}

/** Where it stands: the goal, each version with one word a question, what is under way. */
function standsAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
): VerbAnswer {
	const { records } = context;
	const state = stateOf(records, experiment);
	const { address, phase, question, workOn, goodEnough, samples, rubric } =
		state;
	const versions = (state.versions ?? []).filter((each) => !each.original);
	const original = (state.versions ?? []).find((each) => each.original)?.name;
	const doing = Work.doing(records);
	const newest = versions.at(-1);
	return answerOf(
		context,
		"show",
		[
			`${address} ${phase}${isFiled(experiment) ? "" : ` · ${BEFORE_THE_FILE}`}: ${question}`,
			...(workOn
				? [
						`  works on ${workOn}${state.cases ? `, ${plural(state.cases.tuning.count, "case")}${state.cases.test ? `, ${state.cases.test.count} held back` : ""}` : ""}`,
					]
				: []),
			...(state.rubrics.length > 1
				? rubricLines(state).map((each) => `  ${each}`)
				: [
						`  asks ${(rubric?.criteria ?? []).map(({ name }) => name).join(", ")}`,
					]),
			...versions.map(({ name }) =>
				versionLine(records, experiment.n, original ?? "original", name),
			),
			...(goodEnough ? [`  good enough: ${goodEnough}`] : []),
			`  ${plural(samples.own, "replay")}${samples.reused ? `, ${samples.reused} reused` : ""} · ${moneyText(state.spent)} · ${leftText(records)}`,
			...(phase === "running" && doing ? [`  now: ${doing}`] : []),
		].join("\n"),
		newest && workOn
			? [`gbench show ${newest.name}`]
			: [
					phase === "running"
						? nextVersionOn(context, original ?? "original").line
						: "gbench start --help",
				],
		EXIT.done,
		{ experiment: state },
	);
}

function versionAnswer(
	context: VerbContext<Records>,
	experiment: FiledExperiment,
	version: string,
): VerbAnswer {
	const { records } = context;
	const at: VersionsAt = Versions.at(context);
	const tryLine = gbenchLine("try", version);
	if (version === originalIn(records, experiment))
		return standsAnswer(context, experiment);
	const verdict = verdictOf(records, at, experiment, version);
	if (!verdict)
		return answerOf(
			context,
			"show",
			`${version} · ${keptText(version, samplesOf(records, experiment.n, version))}\n  not judged yet`,
			[tryLine],
			EXIT.done,
		);
	const record = records.comparisons.get(verdict.comparison);
	const labelled = Object.entries(
		record ? judgesOf(records, record) : {},
	).filter(([, { of }]) => of);
	const differ = record ? labelledOtherwise(records, record) : {};
	const isWaiting =
		record !== undefined && Compare.waitingFiles(records, record).length > 0;
	return {
		...answerOf(
			context,
			"show",
			[
				...verdictLines(records, verdict),
				...labelled.flatMap(([name, { same, of }]) => [
					`  "${name}": the person and its judge agree on ${same} of ${of} pairs`,
					...(differ[name] ?? []).map(
						(each) =>
							`    ${each.case}: the person ${each.person}, its judge ${each.judge}${each.why ? `: "${each.why}"` : ""}`,
					),
				]),
			].join("\n"),
			[isWaiting ? tryLine : nextOfVerdict(context, verdict).line],
			EXIT.done,
			{ verdict },
		),
		...(record ? pageOf(context, record) : {}),
	};
}

function caseAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	name: string,
	replay: number,
): VerbAnswer {
	const { records } = context;
	const shown = caseOf(
		records,
		experiment,
		version,
		name,
		Number.isNaN(replay) ? undefined : replay,
	);
	// none under the experiment: made beside it, or there is none, and the cases there are are told
	if (!shown) return heldByNone(context, version, name, replay);
	return {
		...answerOf(
			context,
			"show",
			[
				...shownLines(
					records,
					shown,
					experiment,
					originalIn(records, experiment),
				),
			].join("\n"),
			[
				...(experiment.state === "running" && isFiled(experiment)
					? [nextVersionOn(context, version).line]
					: []),
				`gbench show ${version}`,
			],
			EXIT.done,
			{
				sample: shown.sample,
				...(shown.against ? { against: shown.against } : {}),
				answers: shown.answers,
			},
		),
		...(shown.comparison && shown.pair
			? pageOf(context, shown.comparison, shown.pair.id)
			: {}),
	};
}

/** Two versions side by side: judged against each other where they were, else each against the original. */
function againstAnswer(
	context: VerbContext<Records>,
	experiment: FiledExperiment,
	version: string,
	against: string,
): VerbAnswer {
	const { records } = context;
	const original = originalIn(records, experiment);
	const between = comparisonOf(records, experiment, against, version);
	const on = (a: string, b: string) => {
		const record = comparisonOf(records, experiment, a, b);
		return new Map(
			(record ? (Compare.stateOf(records, record.n)?.verdicts ?? []) : []).map(
				(each) => [each.reading, standingWordOf(each)],
			),
		);
	};
	const direct = on(against, version);
	const [one, other] = [on(original, version), on(original, against)];
	const names = [...new Set([...one.keys(), ...other.keys()])];
	if (!names.length && !between)
		return refused(
			context,
			"show",
			`${version} and ${against} are not both judged`,
			[`gbench show ${version}`],
		);
	return answerOf(
		context,
		"show",
		[
			`${version} against ${against}${between ? "" : ", each judged against the original alone"}`,
			...(between ? [...direct.keys()] : names).map((name) =>
				between
					? `  ${name}: ${direct.get(name)}`
					: `  ${name}: ${version} ${one.get(name) ?? "not asked"} · ${against} ${other.get(name) ?? "not asked"}`,
			),
		].join("\n"),
		[`gbench show ${version}`],
		EXIT.done,
		{ judged: between !== undefined },
	);
}
