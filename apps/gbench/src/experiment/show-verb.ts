// `gbench show [<version>[/<case>[/<replay>[/<call>]]]] [--against <version>]`: where the running experiment stands; a version's
// verdict; one case whole. `show exp:<n>` reads an earlier experiment.
import {
	confirmationsLeftWordsOf,
	EXIT,
	standingWordOf,
	type VerbAnswer,
	type VerbRequest,
	versionMissOf,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import {
	Compare,
	judgesOf,
	labelledOtherwise,
	storeViewLines,
} from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { localTimeText } from "../lib/local-time";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import { closestName } from "../lib/verb-table";
import type { ExperimentRecord, Records, SampleRecord } from "../records";
import { Versions, type VersionsAt } from "../versions";
import { mostKeptGraphOf } from "./draft";
import {
	experimentOfVersion,
	originalIn,
	samplesOf,
	setAsideIn,
	stateOf,
} from "./experiment-state";
import { confirmingOf } from "./finished";
import { notWonAnswer } from "./not-won";
import { Overview } from "./overview";
import { shortList } from "./plan";
import { roundToldOf, roundVerdictOf } from "./round-answer";
import { roundShowLinesOf } from "./round-view";
import { rubricLines } from "./rubric-history";
import { judgedOnOf, setAsideLines } from "./set-aside";
import { callShownLines, caseOf, shownLines } from "./show-case";
import { stageTimeLine } from "./stage-times";
import {
	comparisonOf,
	leftText,
	nextOfVerdict,
	pageOf,
	verdictLines,
	verdictOf,
	versionLine,
} from "./verdict";
import { experimentOfWords } from "./version-numbers";
import { Work } from "./work";
import { nextVersionOn } from "./work-folder";

const EXPERIMENT = /^exp:(\d+)$/;
/** SH3-1: `exp:<n>/<version>[/…]`, a version read in that experiment, whichever one a bare name would find. */
const IN_EXPERIMENT = /^exp:(\d+)\/(.+)$/;
const versionIn = (typed: string) =>
	(IN_EXPERIMENT.exec(typed)?.[2] ?? typed).split("/")[0] as string;

/** How one experiment's answers name its addresses, built in as each answer is made (SH3-1, SH3-12). */
interface ExperimentAddresses {
	/**
	 * `gbench show <address>`, `exp:<n>/` before it unless a bare version is read in this experiment: words with no
	 * `exp:<n>` are read in the running experiment's own numbering, else the newest's (T16), so each line runs to this
	 * one. An address that names no version, or names its experiment already, goes as it is.
	 */
	showLine(address: string): string;
	/** A replay's address heading its answer: as typed, its `exp:<n>/` kept when it was typed with it. */
	heading(address: string): string;
}

function addressesIn(
	records: Records,
	experiment: ExperimentRecord,
	isTypedInIt = false,
): ExperimentAddresses {
	const inIt = (address: string) => `exp:${experiment.n}/${address}`;
	return {
		showLine: (address) =>
			address.startsWith("exp:") ||
			!records.versions.get(address.split("/")[0] ?? "") ||
			experimentOfWords(records, [])?.n === experiment.n
				? gbenchLine("show", address)
				: gbenchLine("show", inIt(address)),
		heading: (address) => (isTypedInIt ? inIt(address) : address),
	};
}

/** No experiment started yet: said, exit 0, with the start line for the graph most kept, else start's help. */
function noExperimentYet(context: VerbContext<Records>): VerbAnswer {
	const most = mostKeptGraphOf(context);
	return answerOf(
		context,
		"show",
		"no experiment yet",
		[most ? gbenchLine("start", most.graph) : "gbench start --help"],
		EXIT.done,
	);
}

/** Whether `show` is asked of an experiment: nothing at all, `exp:<n>`, or a version one was tried with. */
export function isExperimentAddress(
	records: Records,
	typed: string | undefined,
): boolean {
	if (!typed || EXPERIMENT.test(typed) || IN_EXPERIMENT.test(typed))
		return true;
	const version = versionIn(typed);
	return (
		experimentOfVersion(records, version) !== undefined ||
		records.versions.get(version) !== undefined
	);
}

export function showExperiment(
	context: VerbContext<Records>,
	request: VerbRequest,
): VerbAnswer {
	const { records } = context;
	const [given] = request.args;
	const inOne = IN_EXPERIMENT.exec(given ?? "");
	const typed = inOne ? inOne[2] : given;
	const n = EXPERIMENT.exec(given ?? "")?.[1] ?? inOne?.[1];
	const experiment = n
		? records.experiments.get(Number(n))
		: (records.experiments.running() ?? records.experiments.list()[0]);
	// C3 #14: none started yet is a plain read, said with how one starts; an experiment named that isn't there, refused
	if (!experiment && !n) return noExperimentYet(context);
	if (!experiment)
		return refused(context, "show", `no exp:${n}`, ["gbench start --help"]);
	if (!typed || (n && !inOne))
		return standsAnswer(context, experiment, addressesIn(records, experiment));
	const [version = "", name, replay, call] = typed.split("/");
	const tried = inOne ? experiment : experimentOfVersion(records, version);
	if (!tried)
		return refused(context, "show", `${version} was tried in no experiment`, [
			"gbench show",
		]);
	if (inOne && !samplesOf(records, tried.n, version).length) {
		const miss = versionMissOf(stateOf(records, tried), version);
		if (miss) return missingVersion(context, tried, miss);
	}
	// SH3-12: a replay read through `exp:<n>/` is headed by the address as typed, its prefix kept
	const addresses = addressesIn(records, tried, inOne !== null);
	if (name && request.flags.store === true)
		return storeAnswer(
			context,
			tried,
			{ version, name, replay: Number(replay) },
			addresses,
		);
	if (name)
		return caseAnswer(
			context,
			tried,
			{
				version,
				name,
				replay: Number(replay),
				...(call ? { call: Number(call) } : {}),
			},
			addresses,
		);
	const notWon =
		request.flags["not-won"] === true
			? notWonAnswer(context, tried, version, addresses.showLine)
			: undefined;
	if (notWon) return notWon;
	const { against } = request.flags;
	return typeof against === "string"
		? againstAnswer(context, tried, version, against, addresses)
		: {
				...versionAnswer(context, tried, version, addresses),
				// V1-59: the version's own address, not the project's
				address: `gbench://${context.records.project.name}/${version}`,
			};
}

/** V5-2: `exp:2 has no v1: …`, exit 2: its newest version to read, else the try line while it runs, else itself. */
function missingVersion(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	miss: string,
): VerbAnswer {
	const { records } = context;
	const original = originalIn(records, experiment);
	const newest = experiment.setup.versions
		.filter((name) => name !== original)
		.at(-1);
	return refused(context, "show", miss, [
		newest
			? gbenchLine("show", `exp:${experiment.n}/${newest}`)
			: experiment.state === "running"
				? nextVersionOn(context, original).line
				: gbenchLine("show", `exp:${experiment.n}`),
	]);
}

/** `36 replays kept; one is read with gbench show v3/r4`. */
function keptText(
	version: string,
	samples: readonly Pick<SampleRecord, "caseName">[],
): string {
	const [first] = samples;
	return `${plural(samples.length, "replay")} kept${first ? `; one is read with ${gbenchLine("show", `${version}/${first.caseName}`)}` : ""}`;
}

/** `held back: 24 replays of 8 conversations, made by finish: seeded-hotel, r12, …; one is read with gbench show v2/seeded-hotel`
 * (T48): the replays `finish` made, by case, none where it made none; `none held back: 24 new replays of …` where none was
 * (T105, V1-57). */
function heldBackLines(
	records: Records,
	{ n, setup }: ExperimentRecord,
	version: string,
): string[] {
	// on the conversations held back, and those made anew to confirm where none was
	const test = new Set(setup.cases.test ?? []);
	const held = [
		...samplesOf(records, n, version).filter(({ caseName }) =>
			test.has(caseName),
		),
		...samplesOf(records, n, version, true),
	];
	const names = [...new Set(held.map(({ caseName }) => caseName))];
	// T123: counted in conversations, as finish and the dry run count those held back
	const { threads } = Cases.countedOf(Cases.named(records, names));
	const [first] = names;
	return first
		? [
				`  ${test.size ? "held back" : "none held back"}: ${plural(held.length, test.size ? "replay" : "new replay")} of ${plural(threads, "conversation")}, made by finish: ${shortList(names)}; one is read with ${gbenchLine("show", `${version}/${first}`)}`,
			]
		: [];
}

/** Each version's round in waves (sequential-testing §3.6), from the RoundView the page reads; none set aside. */
function roundLinesIn(records: Records, { n }: ExperimentRecord): string[] {
	const clockOf = (iso: string) => localTimeText(iso).slice(11);
	return (Overview.experimentOf(records, n)?.versions ?? []).flatMap(
		({ name, round, setAside }) =>
			round && !setAside
				? roundShowLinesOf(round, name, Date.now(), clockOf)
				: [],
	);
}

/** Where it stands: the goal, each version with one word a question, what is under way. */
function standsAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	{ showLine }: ExperimentAddresses,
): VerbAnswer {
	const { records } = context;
	const state = stateOf(records, experiment);
	const { address, phase, question, cases, goodEnough, samples } = state;
	const setAside = setAsideIn(experiment);
	const versions = state.versions.filter(
		(each) => !each.original && !setAside.has(each.name),
	);
	const original = originalIn(records, experiment);
	const stage = phase === "running" ? Overview.stageNow(records) : undefined;
	// T149: where it stands, its stages timed by its records, as the page's stage carries it
	const stood = Overview.stageIn(records, experiment);
	const newest = versions.at(-1);
	return answerOf(
		context,
		"show",
		[
			// sequential-testing §3.6: the confirmations its conversations held back still allow, on the experiment line
			`${address} ${Overview.stateWordOf(phase, stage)}: ${question} · ${confirmationsLeftWordsOf(Overview.experimentOf(records, experiment.n)?.confirmationsLeft)}`,
			`  works on ${state.workOn}, ${cases.test ? `${plural(cases.tuning.threads, "conversation")}, ${cases.test.threads} held back` : plural(cases.tuning.count, "case")}`,
			...(state.rubrics.length > 1
				? rubricLines(state).map((each) => `  ${each}`)
				: [
						`  asks ${state.rubric.criteria.map(({ name }) => name).join(", ")}`,
					]),
			...versions.map(({ name }) =>
				versionLine(records, experiment.n, original, name),
			),
			...roundLinesIn(records, experiment),
			...setAsideLines(experiment),
			...(goodEnough ? [`  good enough: ${goodEnough}`] : []),
			...heldBackLines(records, experiment, original),
			`  ${plural(samples.own, "replay")}${samples.reused ? `, ${samples.reused} reused` : ""} · ${moneyText(state.spent)} · ${leftText(records)}`,
			// T149, T150: each stage begun, timed by its records; the one under way its time left and how it was told
			...(stood.times ?? []).map((each) => `  ${stageTimeLine(each)}`),
			...(stage && Work.isUnderway(records) ? [`  now: ${stage.words}`] : []),
			...(stage?.halt ? [`  stopped: ${stage.halt.cause}`] : []),
			// V5-m1: the judge files waiting, in the stage's words the brief and the page say
			...(stage?.waiting ? [`  ${stage.waiting}`] : []),
		].join("\n"),
		[
			...(stage?.waiting ? ["gbench judge"] : []),
			newest
				? showLine(newest.name)
				: phase === "running"
					? nextVersionOn(context, original).line
					: "gbench start --help",
		],
		EXIT.done,
		{ experiment: state, stage: stood },
	);
}

function versionAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	addresses: ExperimentAddresses,
): VerbAnswer {
	const { records } = context;
	const at: VersionsAt = Versions.at(context);
	// T122: an ended experiment takes no try: its show is the next line, its version read at its last comparison
	const isEnded = experiment.state === "ended";
	// m10: an ended experiment's version goes on into one of its cases, never back at the experiment's show
	const [firstCase] = samplesOf(records, experiment.n, version);
	const tryLine = isEnded
		? addresses.showLine(
				firstCase ? `${version}/${firstCase.caseName}` : `exp:${experiment.n}`,
			)
		: gbenchLine("try", version);
	if (version === originalIn(records, experiment))
		return standsAnswer(context, experiment, addresses);
	const verdict = verdictOf(
		records,
		at,
		experiment,
		version,
		isEnded ? confirmingOf(records, experiment, version) : undefined,
	);
	if (!verdict)
		return answerOf(
			context,
			"show",
			[
				`${version} · ${keptText(version, samplesOf(records, experiment.n, version))}`,
				"  not judged yet",
				...heldBackLines(records, experiment, version),
			].join("\n"),
			[tryLine],
			EXIT.done,
		);
	// sequential-testing §3.5 (P2, P3): a round that gives no verdict reads as its try answered it
	const told = isEnded ? undefined : roundToldOf(records, experiment, verdict);
	if (told)
		return {
			...answerOf(context, "show", told.text, told.next, EXIT.done, {
				verdict,
				...told.data,
			}),
		};
	const record = records.comparisons.get(verdict.comparison);
	const labelled = Object.entries(
		record ? judgesOf(records, record) : {},
	).filter(([, { of }]) => of);
	const differ = record ? labelledOtherwise(records, record) : {};
	const isWaiting =
		record !== undefined && Compare.waitingFiles(records, record).length > 0;
	const judgedOn = setAsideIn(experiment).has(version)
		? judgedOnOf(records, experiment, version)
		: undefined;
	const next =
		isWaiting || isEnded
			? { line: tryLine }
			: nextOfVerdict(context, verdict, addresses.showLine);
	// a complete round in waves: its waves' line, each guard breached, its next never finish (sequential-testing §3.5)
	const read = roundVerdictOf(
		records,
		experiment,
		verdict,
		verdictLines(records, verdict),
		[next.line],
	);
	const [head = "", ...rest] = read.lines;
	return {
		...answerOf(
			context,
			"show",
			[
				judgedOn === undefined
					? head
					: `${head} · set aside, its results from questions ${judgedOn}`,
				...rest,
				...heldBackLines(records, experiment, version),
				...labelled.flatMap(([name, { same, of }]) => [
					`  "${name}": the person and its judge agree on ${same} of ${of} pairs`,
					...(differ[name] ?? []).map(
						(each) =>
							`    ${each.case}: the person ${each.person}, its judge ${each.judge}${each.why ? `: "${each.why}"` : ""}`,
					),
				]),
				...("asks" in next && next.asks ? [`  ${next.asks}`] : []),
			].join("\n"),
			read.next,
			EXIT.done,
			{ verdict, ...read.data },
		),
		...(record ? pageOf(context, record) : {}),
	};
}

/** A replay `show` reads, as typed: `<version>/<case>[/<replay>[/<call>]]`, its replay NaN when none was. */
interface ReplayAsked {
	version: string;
	name: string;
	replay: number;
	call?: number;
}

/** `show <version>/<case> --store` (CLI decision 11): the replay's store against its case's seed, beside the original's. */
function storeAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	{ version, name, replay }: ReplayAsked,
	{ showLine, heading }: ExperimentAddresses,
): VerbAnswer {
	const shown = caseOf(
		context.records,
		experiment,
		version,
		name,
		Number.isNaN(replay) ? undefined : replay,
	);
	const address = `${version}/${name}${shown ? `/${shown.replay}` : ""}`;
	if (!shown?.sample.store)
		return refused(
			context,
			"show",
			`${heading(address)} has no store: ${shown ? "its case is a step's, its store not seeded" : "no replay of it"}`,
			[showLine(shown ? address : version)],
		);
	const original = originalIn(context.records, experiment);
	const against = shown.against?.store;
	const taskId = context.records.cases.get(name)?.taskId;
	const origin = taskId && context.records.entries.get(taskId)?.origin;
	return answerOf(
		context,
		"show",
		[
			`${heading(address)} · store${origin ? ` · its case ${origin === "seeded" ? "seeded" : `from the ${origin}`}` : ""}`,
			...storeViewLines(shown.sample.store),
			...(against
				? [
						`${original}'s replay:`,
						...storeViewLines(against).map((line) => `  ${line}`),
					]
				: []),
		].join("\n"),
		[showLine(address)],
		EXIT.done,
		{ store: shown.sample.store },
	);
}

function caseAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	{ version, name, replay, call }: ReplayAsked,
	{ showLine, heading }: ExperimentAddresses,
): VerbAnswer {
	const { records } = context;
	const shown = caseOf(
		records,
		experiment,
		version,
		name,
		Number.isNaN(replay) ? undefined : replay,
	);
	if (!shown) {
		const there = [false, true].flatMap((isFresh) =>
			samplesOf(records, experiment.n, version, isFresh),
		);
		const cases = [...new Set(there.map(({ caseName }) => caseName))];
		// T122: a case not there: the one meant, its line the next
		// m9: within two edits, else the case its last part names (`intake-u3` for `u3`)
		const lastPart = name.split(/[-_/]/).at(-1) ?? name;
		const guess = cases.includes(name)
			? undefined
			: (closestName(name, cases) ??
				cases.find(
					(each) => each === lastPart || each.endsWith(`-${lastPart}`),
				));
		return refused(
			context,
			"show",
			there.length
				? `${version} has no replay ${Number.isNaN(replay) ? "" : `${replay} `}of ${name}${guess ? `: did you mean ${guess}?` : ""}; its cases: ${shortList(cases)}`
				: `${version} has no replay yet`,
			[showLine(guess ? `${version}/${guess}` : version)],
		);
	}
	const address = `${version}/${name}/${shown.replay}`;
	if (call !== undefined) {
		const lines = callShownLines(shown, call, heading);
		return lines
			? answerOf(
					context,
					"show",
					lines.join("\n"),
					[showLine(address)],
					EXIT.done,
					{ call: shown.sample.calls[call - 1] },
				)
			: refused(
					context,
					"show",
					`${heading(address)} has no call ${call}: ${plural(shown.sample.calls.length, "model call")} behind it`,
					[showLine(address)],
				);
	}
	const next =
		experiment.state === "running"
			? nextVersionOn(context, version)
			: undefined;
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
					heading,
				),
				...(next?.asks ? [`  ${next.asks}`] : []),
			].join("\n"),
			[...(next ? [next.line] : []), showLine(version)],
			EXIT.done,
			{
				...(shown.label ? { label: shown.label } : {}),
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
	experiment: ExperimentRecord,
	version: string,
	against: string,
	{ showLine }: ExperimentAddresses,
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
			[showLine(version)],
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
		[showLine(version)],
		EXIT.done,
		{ judged: between !== undefined },
	);
}
