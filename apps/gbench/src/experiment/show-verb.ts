// `gbench show [<version>[/<case>[/<replay>[/<call>]]]] [--against <version> | --diff]`: where the running experiment stands; a version's
// verdict; one case whole. `show exp:<n>` reads an earlier experiment.

import { existsSync } from "node:fs";
import {
	EXIT,
	type ExperimentStage,
	NOT_JUDGED,
	type NowDoing,
	noneWordsOf,
	questionWordOf,
	type SumLine,
	type VerbAnswer,
	type VerbRequest,
	versionMissOf,
} from "@graph-bench/contracts";
import {
	answeredBy,
	Compare,
	judgesOf,
	labelledOtherwise,
	storeViewLines,
} from "../compare";
import { dayBudgetOf, extendLine, limitOf } from "../cost";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import { closestName } from "../lib/verb-table";
import {
	type ComparisonRecord,
	type ExperimentRecord,
	isListedIn,
	type Records,
	type SampleRecord,
	type VersionRecord,
} from "../records";
import { FIX_AT_LOAD, Versions } from "../versions";
import { beforeFirstVersion } from "./before-first-version";
import {
	type CasesTable,
	casesTableLines,
	casesTableOf,
	whyLostLines,
} from "./cases-table";
import { mostKeptGraphOf } from "./draft";
import { type Finished, finishedOf } from "./finished";
import { Halts } from "./halts";
import {
	firstReadLine,
	originalLines,
	stoppedLines,
	unjudgedLines,
} from "./original-lines";
import { nextOfPartial, partialText } from "./partial-text";
import {
	casesCountedText,
	casesShown,
	casesThere,
	LIST_LINE,
	noRunText,
} from "./reading/cases-listed";
import { partialMarkOf } from "./reading/cases-tried";
import {
	experimentOfVersion,
	originalIn,
	originalsOf,
	referenceOf,
	samplesOf,
	stateOf,
} from "./reading/experiment-state";
import { nowWords } from "./reading/now-doing";
import { itselfOf } from "./reading/original-alone";
import { Overview, pairsToLabel } from "./reading/overview";
import { replaysOf } from "./reading/replay-pairs";
import { rubricLines, rubricsOf } from "./reading/rubric-history";
import { shortList } from "./reading/short-list";
import { stageTimeLine } from "./reading/stage-times";
import {
	comparisonOf,
	confirmingOf,
	newestComparisonOf,
} from "./reading/standing-comparison";
import { confirmingOn, wantedOf } from "./reading/waves";
import { WorkNow } from "./reading/work-now";
import { heldLines, outcomeLines } from "./report";
import { goneText, sentAnswer } from "./sent-by-version";
import { sentData, sentLines } from "./sent-changes";
import { callsAnswer } from "./show-calls";
import {
	type CaseShown,
	callShownLines,
	caseData,
	caseOf,
	judgedAgainst,
	shownLines,
} from "./show-case";
import { diffAnswer } from "./show-diff";
import {
	askedText,
	caseOfOriginalPageOf,
	EARLIER_RUBRIC,
	identicalTexts,
	labelled,
	leftText,
	pageOf,
	questionReasonsOf,
	toLabelLine,
	type VersionVerdict,
	verdictLines,
	verdictOf,
	versionLine,
} from "./verdict";
import { experimentOfWords } from "./version-numbers";
import { whoReadsWhat } from "./who-reads-what";
import { nextVersionOn } from "./work-folder";
import { noAnswer } from "./yes-answers";

const EXPERIMENT = /^exp:(\d+)$/;
/** SH3-1: `exp:<n>/<version>[/…]`, a version read in that experiment, whichever one a bare name would find. */
const IN_EXPERIMENT = /^exp:(\d+)\/(.+)$/;
const versionIn = (typed: string) =>
	(IN_EXPERIMENT.exec(typed)?.[2] ?? typed).split("/")[0] as string;

/**
 * SH3-1: an answer's `show` lines for this experiment's versions carry its prefix unless a bare version is read in this
 * experiment: words with no `exp:<n>` are read in the running experiment's own numbering, else the newest's (T16), the
 * reading `inOwnNumbers` makes, so each line runs to this one.
 */
function inItsExperiment(
	records: Records,
	experiment: ExperimentRecord,
	answer: VerbAnswer,
): VerbAnswer {
	const isReadHere = experimentOfWords(records, [])?.n === experiment.n;
	const own = (address: string) =>
		address.startsWith("exp:") ||
		!records.versions.get(address.split("/")[0] ?? "") ||
		isReadHere
			? undefined
			: gbenchLine("show", `exp:${experiment.n}/${address}`);
	const line = (each: string) => {
		const [, address = "", flags = ""] =
			/^gbench show '?([^'\s]+)'?( --(?:diff|no|calls|against|sent|lost).*)?$/.exec(
				each,
			) ?? [];
		const whole = address ? own(address) : undefined;
		return whole ? `${whole}${flags}` : each;
	};
	// V7-6: the show lines its words hold too (`one is read with gbench show original/r1`)
	const text = answer.text.replace(
		/gbench show ([^\s;,'`]+)/g,
		(whole, address: string) => own(address) ?? whole,
	);
	return { ...answer, text, next: answer.next.map(line) };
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
		: records.experiments.current();
	// C3 #14: none started yet is a plain read, said with how one starts; an experiment named that isn't there, refused
	if (!experiment && !n) return noExperimentYet(context);
	if (!experiment)
		return refused(context, "show", `no exp:${n}`, ["gbench start --help"]);
	const isDiff = request.flags.diff === true;
	if (isDiff && (!typed || (n && !inOne) || request.flags.against))
		return diffOfNoVersion(
			context,
			experiment,
			n && !inOne ? undefined : typed,
		);
	if (!typed || (n && !inOne))
		return inItsExperiment(
			records,
			experiment,
			standsAnswer(context, experiment),
		);
	const [version = "", name, ...within] = typed.split("/");
	const [replay, call] = within;
	const tried = inOne ? experiment : experimentOfVersion(records, version);
	if (!tried && isLookUnheld(records, version))
		return lookUnheldAnswer(context, experiment, version);
	if (!tried)
		return refused(context, "show", `${version} was tried in no experiment`, [
			"gbench show",
		]);
	if (inOne && !samplesOf(records, tried.n, version).length) {
		const miss = versionMissOf(stateOf(records, tried), version);
		if (miss) return missingVersion(context, tried, miss);
	}
	// SH3-12: a replay read through `exp:<n>/` is headed by the address as typed, its prefix kept
	const mine = (answer: VerbAnswer) =>
		inItsExperiment(
			records,
			tried,
			inOne && answer.text.startsWith(`${version}/`)
				? { ...answer, text: `exp:${tried.n}/${answer.text}` }
				: answer,
		);
	const nothing = name && namingNothing(records, tried, version, name, within);
	if (nothing)
		return mine(
			refused(context, "show", nothing.says, [
				gbenchLine("show", nothing.works),
			]),
		);
	if (isDiff) {
		const k = replay ? Number(replay) : undefined;
		const isThere = name
			? caseOf(records, tried, version, name, k)
			: samplesOf(records, tried.n, version).length;
		return mine(
			isThere
				? diffAnswer(context, tried, version, {
						...(name ? { name } : {}),
						...(k ? { replay: k } : {}),
						...(request.flags.max === undefined
							? {}
							: { max: request.flags.max }),
					})
				: noReplayAnswer(context, tried, version, name ?? "", k),
		);
	}
	const { no, calls, max } = request.flags;
	const beside =
		typeof request.flags.against === "string"
			? versionAgainst(context, tried, version, request.flags.against)
			: undefined;
	if (typeof beside === "object") return mine(beside);
	if (beside && (no || request.flags.store === true))
		return mine(
			refused(
				context,
				"show",
				`--${no ? "no" : "store"} reads ${version} beside what it is judged against: --against goes with a version, a case or --calls`,
				[gbenchLine("show", typed, ...(no ? ["--no"] : ["--store"]))],
			),
		);
	if (request.flags.sent === true)
		return mine(
			name
				? caseSentAnswer(
						context,
						tried,
						version,
						name,
						replay ? Number(replay) : undefined,
						beside,
					)
				: samplesOf(records, tried.n, version).length
					? sentAnswer(context, tried, version, {
							...(beside ? { against: beside } : {}),
							max,
						})
					: noReplayAnswer(context, tried, version, "", undefined),
		);
	if (request.flags.lost === true)
		return mine(lostAnswer(context, tried, version, name, beside));
	if (no || calls) {
		const k = replay ? Number(replay) : undefined;
		const isThere = name
			? caseOf(records, tried, version, name, k)
			: samplesOf(records, tried.n, version).length;
		if (!isThere)
			return mine(noReplayAnswer(context, tried, version, name ?? "", k));
		if (no)
			return mine(
				noAnswer(context, tried, version, {
					...(name ? { name } : {}),
					question: no,
					max,
				}),
			);
		return mine(
			name && calls
				? callsAnswer(
						context,
						tried,
						{
							version,
							name,
							...(k ? { replay: k } : {}),
							...(beside ? { against: beside } : {}),
						},
						{ calls, max },
					)
				: refused(
						context,
						"show",
						"--calls reads one replay beside the other side's: name its case",
						[gbenchLine("show", version)],
					),
		);
	}
	if (name && request.flags.store === true)
		return mine(storeAnswer(context, tried, version, name, Number(replay)));
	if (name)
		return mine(
			caseAnswer(context, tried, version, name, Number(replay), {
				...(call ? { call: Number(call) } : {}),
				...(beside ? { against: beside } : {}),
			}),
		);
	return mine(
		beside
			? againstAnswer(context, tried, version, beside)
			: {
					...goingOnFromCap(
						context,
						tried,
						version,
						versionAnswer(
							context,
							tried,
							version,
							request.flags.judging === true,
						),
					),
					// V1-59: the version's own address, not the project's; V6-5: its experiment's, so it reads back to it
					address: `gbench://${context.records.project.name}/exp:${tried.n}/${version}`,
				},
	);
}

/**
 * V1-52: what an address says after a case of its version, `<replay>/<call>`, when a part of it is one too many or names
 * nothing, with the address that works: the pair itself where the part is one of the version's, else up to that part.
 */
function namingNothing(
	records: Records,
	{ n }: ExperimentRecord,
	version: string,
	name: string,
	within: readonly string[],
): { says: string; works: string } | undefined {
	const at = within.findIndex(
		(part, index) => index > 1 || !/^[1-9]\d*$/.test(part),
	);
	// a case that isn't there is said by its own refusal, with the one meant
	if (
		at < 0 ||
		!samplesOf(records, n, version).some(({ caseName }) => caseName === name)
	)
		return undefined;
	const part = within[at] ?? "";
	const upTo = [version, name, ...within.slice(0, at)].join("/");
	const pair = replaysOf(records, n, version)?.pairs.find(
		({ id, b }) => id === part && b,
	);
	if (pair)
		return {
			says: `${part} compares two replays of ${pair.case}: it comes right after the version`,
			works: `exp:${n}/${version}/${part}`,
		};
	const wanted = ["a replay's number", "a model call's number"][at];
	return {
		says: `${upTo} has no "${part}": ${wanted ? `after it comes ${wanted}, or nothing` : "nothing comes after a model call"}`,
		works: upTo,
	};
}

/** V1-54: of a version the day's budget stopped, what goes on first: the person's yes while that day's is too low, then its line. */
function goingOnFromCap(
	{ records }: VerbContext<Records>,
	{ n, state }: ExperimentRecord,
	version: string,
	answer: VerbAnswer,
): VerbAnswer {
	const stop = Halts.stopOf(records, n, version);
	if (state === "ended" || stop?.needs === undefined) return answer;
	const budget = dayBudgetOf(records);
	const isShort =
		stop.at >= records.today().startedAt &&
		(budget ? limitOf(budget) : 0) < stop.needs;
	const tryLine = gbenchLine("try", version);
	const first = [
		...(isShort ? [extendLine(records, stop.needs)] : []),
		tryLine,
	];
	return {
		...answer,
		next: [...first, ...answer.next.filter((line) => line !== tryLine)],
	};
}

/** A version tried in full nowhere and with no replay held: a look under way, or one whose server never answered (V7-2). */
const isLookUnheld = (records: Records, version: string) => {
	const record = records.versions.get(version);
	return (
		record !== undefined &&
		!record.original &&
		!records.experiments
			.list()
			.some(
				({ n, setup }) =>
					setup.versions.includes(version) ||
					samplesOf(records, n, version).length > 0,
			)
	);
};

/** V7-2: a look with nothing replayed, read by its commit: no replay kept, and its server's log where it wrote one. */
function lookUnheldAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
): VerbAnswer {
	const { records } = context;
	const record = records.versions.get(version) as VersionRecord;
	const log = Versions.serverLogOf(records, record);
	const [firstCase = ""] = casesThere(records, experiment).order;
	const hasLog = existsSync(log);
	// fixed, it is another commit: tried again from its folder, as the caller reaches it, as try says it (V8-7)
	const again = gbenchLine(
		"try",
		hasLog ? pathFromCaller(context, record.worktree) : version,
		"--only",
		firstCase,
	);
	return answerOf(
		context,
		"show",
		[
			[version, record.why].filter(Boolean).join(" · "),
			`  no replay kept${hasLog ? `: its server never answered; its log: ${log}` : ""}`,
		].join("\n"),
		hasLog && !Versions.endedOnItsAddressFile(log)
			? [FIX_AT_LOAD, again]
			: [again],
		EXIT.done,
	);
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
	return inItsExperiment(
		records,
		experiment,
		refused(context, "show", miss, [
			newest
				? gbenchLine("show", `exp:${experiment.n}/${newest}`)
				: experiment.state === "running"
					? nextVersionOn(context, original).line
					: gbenchLine("show", `exp:${experiment.n}`),
		]),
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

/** `to confirm: 24 replays of 8 conversations, made by finish: seeded-hotel, r12, …; one is read with gbench show v2/seeded-hotel`
 * (T48): the replays `finish` made, by case, none where it made none. */
function confirmingLines(
	records: Records,
	{ n, setup }: ExperimentRecord,
	version: string,
): string[] {
	const confirming = new Set(
		setup.versions.flatMap((each) => [...confirmingOn(setup, each).keys()]),
	);
	const tried = wantedOf(setup, version);
	const held = samplesOf(records, n, version).filter(
		({ caseName }) => confirming.has(caseName) && !tried.has(caseName),
	);
	const names = [...new Set(held.map(({ caseName }) => caseName))];
	const [first] = names;
	return first
		? [
				`  to confirm: ${plural(held.length, "replay")} of ${casesCountedText(records, n, names)}, made by finish: ${shortList(names)}; one is read with ${gbenchLine("show", `${version}/${first}`)}`,
			]
		: [];
}

/** Where it stands: the goal, each version with one word a question, what is under way. */
function standsAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
): VerbAnswer {
	const { records } = context;
	const state = stateOf(records, experiment);
	const { address, phase, question, goodEnough, samples } = state;
	const versions = state.versions.filter((each) => !each.original);
	const original = originalIn(records, experiment);
	const stage = phase === "running" ? Overview.stageNow(records) : undefined;
	// T149: where it stands, its stages timed by its records, as the page's stage carries it
	const stood = Overview.stageIn(records, experiment);
	const newest = versions.at(-1);
	const firstNext = Overview.nextLineOf(stage);
	const { cases, recorded, everyCase } = casesShown(records, experiment);
	const first =
		!newest && phase === "running" && recorded
			? beforeFirstVersion(context, experiment)
			: undefined;
	// those its versions ran on, of those with a run, as the page counts
	const casesText = !recorded
		? noneWordsOf("case", phase)
		: cases && cases < recorded
			? `${cases} of ${recorded} cases`
			: plural(recorded, "case");
	const left = noRunText({
		left: everyCase.flatMap((each) => (each.run ? [] : [each.case])),
	});
	return answerOf(
		context,
		"show",
		[
			`${address} ${Overview.stateWordOf(records, state, stage)}: ${question}`,
			`  works on ${state.workOn}, ${casesText}`,
			...(state.rubrics.length > 1
				? rubricLines(state).map((each) => `  ${each}`)
				: [
						state.rubric.criteria.length
							? `  asks ${state.rubric.criteria.map(({ name }) => name).join(", ")}`
							: `  ${noneWordsOf("rubric", phase)}`,
					]),
			...(left ? [`  ${left}`] : []),
			...versions.map(({ name }) =>
				[
					versionLine(records, experiment, name),
					partialMarkOf(records, experiment, name),
				]
					.filter(Boolean)
					.join(" · "),
			),
			...Object.keys(experiment.setup.stopped ?? {}).map((name) =>
				[
					`  ${name}`,
					records.versions.get(name)?.why,
					"stopped, counts in nothing",
				]
					.filter(Boolean)
					.join(" · "),
			),
			...(goodEnough ? [`  good enough: ${goodEnough}`] : []),
			...confirmingLines(records, experiment, original),
			`  ${plural(samples.own, "replay")}${samples.reused ? `, ${samples.reused} reused` : ""} · ${moneyText(state.spent)} · ${leftText(records)}`,
			// T149, T150: each stage begun, timed by its records; the one under way its time left and how it was told
			...(stood.times ?? []).map((each) => `  ${stageTimeLine(each)}`),
			...nowLines(records, stage, stage && Overview.nowOf(records, experiment)),
			...(stage?.halt ? [`  stopped: ${stage.halt.cause}`] : []),
			// V5-m1: the judge files waiting, in the stage's words the brief and the page say
			...(stage?.waiting ? [`  ${stage.waiting}`] : []),
			...(first && !firstNext && !left ? [`  ${first.how}`] : []),
		].join("\n"),
		[
			...(firstNext ? [firstNext] : []),
			newest
				? `gbench show ${newest.name}`
				: (first?.line ??
					(phase === "running" ? LIST_LINE : "gbench start --help")),
		],
		EXIT.done,
		{ experiment: state, stage: stood, ...originalsOf(records, experiment) },
	);
}

/** V1-59: what `finish` found of a version, by the questions in force; none before it answered. */
const foundByFinish = (
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): Finished | undefined =>
	records.decisions.of(experiment.n).some((each) => each.version === version)
		? finishedOf(records, experiment, version)
		: undefined;

/** What a version whose server didn't start waits for, as `try` said it (V1-61): its code fixed, another commit of its folder. */
function afterNotStarted(
	context: VerbContext<Records>,
	{ n, state }: ExperimentRecord,
	version: string,
): string[] | undefined {
	const { records } = context;
	const { fixFirst, line = gbenchLine("try", version) } =
		Halts.stopOf(records, n, version) ?? {};
	if (!fixFirst || state === "ended") return undefined;
	if (!fixFirst.includes(FIX_AT_LOAD)) return [...fixFirst, line];
	const { worktree = "" } = records.versions.get(version) ?? {};
	// the same line on the folder: its next commit is another version
	const [verb = "try", , ...flags] = line
		.replace(/^.*?(?=try|finish)/, "")
		.split(" ");
	return Versions.isCheckout(worktree)
		? [
				...fixFirst,
				[gbenchLine(verb, pathFromCaller(context, worktree)), ...flags].join(
					" ",
				),
			]
		: undefined;
}

/** Under a judged version's verdict: what it no longer says to the model, who read what, its cases, why it lost. */
function judgedPageLines(
	records: Records,
	experiment: ExperimentRecord,
	record: ComparisonRecord,
	table: CasesTable,
	/** The command that says every loss, where it isn't the version's own. */
	lostLine?: string,
): string[] {
	const gone = goneText(records, record, { isJudged: true });
	const reads = whoReadsWhat(record.setup.criteria, {
		common: experiment.setup.file.read.read,
		readTexts: record.setup.readTexts,
	});
	return [
		...(gone ? [`  ⚠ ${gone}`] : []),
		...(reads ? [`  ${reads}`] : []),
		...casesTableLines(table),
		...whyLostLines(records, record, table, lostLine ? { line: lostLine } : {}),
	];
}

function versionAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	isJudgingAsked: boolean,
): VerbAnswer {
	const { records } = context;
	// T122: an ended experiment takes no try: its show is the next line, its version read at its last comparison
	const isEnded = experiment.state === "ended";
	// m10: an ended experiment's version goes on into one of its cases, never back at the experiment's show
	const [firstCase] = samplesOf(records, experiment.n, version);
	const tryLine = isEnded
		? gbenchLine(
				"show",
				firstCase ? `${version}/${firstCase.caseName}` : `exp:${experiment.n}`,
			)
		: gbenchLine("try", version);
	if (version === originalIn(records, experiment))
		return originalAnswer(context, experiment, version, isJudgingAsked);
	const verdict = verdictOf(
		records,
		experiment,
		version,
		isEnded ? confirmingOf(records, experiment, version) : undefined,
	);
	if (!verdict && !experiment.setup.rubric.criteria.length)
		return answerOf(
			context,
			"show",
			unjudgedLines(records, experiment, version).join("\n"),
			afterNotStarted(context, experiment, version) ?? [
				firstReadLine(records, experiment, version),
			],
			EXIT.done,
		);
	if (!verdict)
		return answerOf(
			context,
			"show",
			[
				`${version} · ${keptText(version, samplesOf(records, experiment.n, version))}`,
				"  not judged yet",
				...stoppedLines(records, experiment, version),
				...confirmingLines(records, experiment, version),
			].join("\n"),
			afterNotStarted(context, experiment, version) ?? [tryLine],
			EXIT.done,
		);
	const record = records.comparisons.get(verdict.comparison);
	const checkedByPerson = Object.entries(
		record ? judgesOf(records, record) : {},
	).filter(([, { of }]) => of);
	const differ = record ? labelledOtherwise(records, record) : {};
	const toLabel = pairsToLabel(records, experiment);
	// the result stands while a new wave's files wait for their judges
	const newest = newestComparisonOf(
		records,
		experiment,
		referenceOf(records, experiment, version),
		version,
	);
	const isWaiting =
		newest !== undefined &&
		(WorkNow.judgedFor(records)?.includes(newest.n) ?? true) &&
		Compare.waitingFiles(records, newest).length > 0;
	const judging = judgingSum(records, newest ?? record);
	const isEarlier =
		record !== undefined &&
		record.setup.rubric < rubricsOf(experiment.setup).length;
	const found = foundByFinish(records, experiment, version);
	// ended, its result below is already the one there
	const underHeld = found && !isEnded ? heldLines(found) : [];
	const table = record && casesTableOf(records, experiment, record);
	const [head = "", ...rest] = verdictLines(records, verdict, {
		isUnderHeld: underHeld.length > 0,
		hasTable: table !== undefined,
	});
	const partial = partialText(records, experiment, version);
	const over = isEnded
		? tryLine
		: found?.kind === "confirmed"
			? gbenchLine("finish")
			: undefined;
	const next = isWaiting
		? ["gbench judge --panel"]
		: over
			? [
					over,
					...(verdict.questions.some(({ hasNo }) => hasNo)
						? [gbenchLine("show", version, "--no")]
						: []),
				]
			: nextOfPartial(context, experiment, verdict, { isShown: true }).lines;
	return {
		...answerOf(
			context,
			"show",
			[
				[head, ...(isEarlier ? [EARLIER_RUBRIC] : [])].join(" · "),
				...(partial ? [`  ${partial}`] : []),
				...(found ? outcomeLines(found) : []),
				...stoppedLines(records, experiment, version),
				...underHeld,
				...rest,
				...(table
					? [
							...judgedPageLines(
								records,
								experiment,
								record as ComparisonRecord,
								table,
							),
						]
					: []),
				...(isJudgingAsked ? sumLines(judging) : []),
				...judgingLines(records, experiment, verdict),
				...confirmingLines(records, experiment, version),
				...checkedByPerson.flatMap(([name, { same, of }]) => [
					`  "${name}": the person and its judge agree on ${same} of ${of} pairs`,
					...(differ[name] ?? []).map(
						(each) =>
							`    ${each.case}: the person ${each.person}, its judge ${each.judge}${each.why ? `: ${each.why}` : ""}`,
					),
				]),
				...(toLabel ? [toLabelLine(context, experiment.n, toLabel)] : []),
			].join("\n"),
			next,
			EXIT.done,
			{ verdict, ...(judging.length ? { judging } : {}) },
		),
		...(record ? pageOf(context, record) : {}),
	};
}

/** C3-7: the original read like a version: its replays kept, its cases, those that confirmed a version; the newest version next. */
function originalAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	original: string,
	isJudgingAsked: boolean,
): VerbAnswer {
	const { records } = context;
	const judging = judgingSum(records, itselfOf(records, experiment));
	const samples = samplesOf(records, experiment.n, original);
	const cases = [...new Set(samples.map(({ caseName }) => caseName))];
	const isJudged = itselfOf(records, experiment) !== undefined;
	const newest = stateOf(records, experiment)
		.versions.filter((each) => !each.original)
		.at(-1);
	return answerOf(
		context,
		"show",
		[
			...originalLines(records, experiment),
			`  ${keptText(original, samples)}`,
			...(isJudged && cases.length ? [`  cases: ${shortList(cases)}`] : []),
			...(isJudgingAsked ? sumLines(judging) : []),
			...confirmingLines(records, experiment, original),
		].join("\n"),
		[
			newest
				? gbenchLine("show", newest.name)
				: `gbench show exp:${experiment.n}`,
		],
		EXIT.done,
		judging.length ? { judging } : undefined,
	);
}

const judgingSum = (
	records: Records,
	comparison: ComparisonRecord | undefined,
): SumLine[] => (comparison && Compare.judgingSumOf(records, comparison)) ?? [];

const SIGN = { times: "×", less: "−", more: "+", is: "=", part: " " } as const;

/** How the replays judged lead to the judgments (runs-cases-waves#D39): `24 replays judged`, `× 4 criteria a judge answers`. */
const sumLines = (sum: readonly SumLine[]): string[] =>
	labelled("judging", sum, ({ says, count, by }) =>
		by ? `${SIGN[by]} ${count} ${says}` : `${count} ${says}`,
	);

/**
 * What goes on now, as the page is told it (S40.2); of replays and judging the stage's words, their time left with them; V8-9: none at work, that nothing is under way
 * (the state word stays the experiment's, D1-2); none once it ended, or where a stop says why.
 */
function nowLines(
	records: Records,
	stage: ExperimentStage | undefined,
	now: NowDoing | undefined,
): string[] {
	const isTimed =
		now?.what === "replaying" ||
		now?.what === "judging" ||
		now?.what === "waiting on the rate limit";
	if (now && !isTimed) return [`  now: ${nowWords(now)}`];
	if (stage && WorkNow.isUnderway(records)) return [`  now: ${stage.words}`];
	return stage && !stage.halt ? ["  now: nothing under way"] : [];
}

/** V6-1: while questions wait on their judges, what stopped the line and the judge files waiting, in bare show's words. */
function judgingLines(
	records: Records,
	experiment: ExperimentRecord,
	verdict: VersionVerdict,
): string[] {
	if (
		experiment.state !== "running" ||
		!verdict.questions.some(({ says }) => says === NOT_JUDGED)
	)
		return [];
	const { halt, waiting } = Overview.stageIn(records, experiment);
	return [
		...(halt ? [`  stopped: ${halt.cause}`] : []),
		...(waiting ? [`  ${waiting}`] : []),
	];
}

/** `show <version>/<case> --store` (CLI decision 11): the replay's store against its case's seed, beside the original's. */
function storeAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	name: string,
	replay: number,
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
			`${address} has no store: ${shown ? "its case is a step's, its store not seeded" : "no replay of it"}`,
			[gbenchLine("show", shown ? address : version)],
		);
	const original = originalIn(context.records, experiment);
	const against = shown.against?.store;
	const taskId = context.records.cases.get(experiment.n, name)?.taskId;
	const origin = taskId && context.records.entries.get(taskId)?.origin;
	return answerOf(
		context,
		"show",
		[
			`${address} · store${origin ? ` · its case ${origin === "seeded" ? "seeded" : `from the ${origin}`}` : ""}`,
			...storeViewLines(shown.sample.store),
			...(against
				? [
						`${original}'s replay:`,
						...storeViewLines(against).map((line) => `  ${line}`),
					]
				: []),
		].join("\n"),
		[gbenchLine("show", address)],
		EXIT.done,
		{ store: shown.sample.store },
	);
}

/** `v1 has no replay 9 of r1; its cases: …`, or that it has none yet, with the line of what is there. */
function noReplayAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	name: string,
	replay: number | undefined,
): VerbAnswer {
	const { records } = context;
	const { n, setup } = experiment;
	const setAside = isListedIn(setup.file.read)(name)
		? 0
		: records.experiments
				.heldEver(n)
				.filter((each) => each.version === version && each.caseName === name)
				.length;
	if (setAside)
		return refused(
			context,
			"show",
			`${version} has ${plural(setAside, "replay")} of ${name}, set aside since the case was taken out of the list: with its line back in ${pathFromCaller(context, setup.file.path)} they count again`,
			[gbenchLine("show", version)],
		);
	const there = samplesOf(records, n, version);
	const cases = [...new Set(there.map(({ caseName }) => caseName))];
	// T122: a case not there: the one meant, its line the next
	// m9: within two edits, else the case its last part names (`intake-u3` for `u3`)
	const lastPart = name.split(/[-_/]/).at(-1) ?? name;
	const guess = cases.includes(name)
		? undefined
		: (closestName(name, cases) ??
			cases.find((each) => each === lastPart || each.endsWith(`-${lastPart}`)));
	return refused(
		context,
		"show",
		there.length
			? `${version} has no replay ${replay ? `${replay} ` : ""}of ${name}${guess ? `: did you mean ${guess}?` : ""}; its cases: ${shortList(cases)}`
			: `${version} has no replay yet`,
		[gbenchLine("show", guess ? `${version}/${guess}` : version)],
	);
}

/** `--diff` with no one version to read, or a second one named: refused with the newest version's, or the one typed. */
function diffOfNoVersion(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	typed: string | undefined,
): VerbAnswer {
	const { records } = context;
	const original = originalIn(records, experiment);
	const version =
		typed ??
		experiment.setup.versions.filter((name) => name !== original).at(-1);
	return inItsExperiment(
		records,
		experiment,
		refused(
			context,
			"show",
			"--diff reads one version beside what it is judged against",
			[
				version
					? gbenchLine("show", version, "--diff")
					: gbenchLine("show", `exp:${experiment.n}`),
			],
		),
	);
}

/** Why a version lost, every reason: the version's own page has eight at most. */
function lostAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	name?: string,
	against?: string,
): VerbAnswer {
	const { records } = context;
	const { comparison } = verdictOf(records, experiment, version) ?? {};
	const record = against
		? comparisonOf(records, experiment, against, version)
		: comparison === undefined
			? undefined
			: records.comparisons.get(comparison);
	if (name || !record)
		return refused(
			context,
			"show",
			name
				? "--lost reads a whole version: a pair says its own judges' reasons"
				: `${version} has no judged replay${against ? ` against ${against}` : ""} to read a reason of`,
			[gbenchLine("show", name ? `${version}/${name}` : version)],
		);
	const table = casesTableOf(records, experiment, record);
	const lines = whyLostLines(records, record, table, { all: true });
	return answerOf(
		context,
		"show",
		[
			`exp:${experiment.n} · ${version} · against ${record.setup.a}`,
			...(lines.length ? lines : ["  lost on no replay with a reason"]),
		].join("\n"),
		[gbenchLine("show", version)],
		EXIT.done,
	);
}

/** What each call of one replay was sent, beside the other side's: the lines changed. */
function caseSentAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	name: string,
	replay?: number,
	against?: string,
): VerbAnswer {
	const { records } = context;
	const shown = caseOf(records, experiment, version, name, replay, against);
	if (!shown) return noReplayAnswer(context, experiment, version, name, replay);
	const address = `${version}/${name}/${shown.replay}`;
	const lines = sentLines(shown);
	return answerOf(
		context,
		"show",
		[
			address,
			...(lines.length ? lines : ["  no other side to set its calls beside"]),
		].join("\n"),
		[gbenchLine("show", address, ...(against ? ["--against", against] : []))],
		EXIT.done,
		sentData(shown),
	);
}

function caseAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	name: string,
	replay: number,
	{ call, against }: { call?: number; against?: string } = {},
): VerbAnswer {
	const { records } = context;
	const shown = caseOf(
		records,
		experiment,
		version,
		name,
		Number.isNaN(replay) ? undefined : replay,
		against,
	);
	if (!shown)
		return noReplayAnswer(
			context,
			experiment,
			version,
			name,
			Number.isNaN(replay) ? undefined : replay,
		);
	const address = `${version}/${name}/${shown.replay}`;
	// judged against it or not, the two are read wherever both have a replay of the case
	const isUnjudged = against !== undefined && !shown.answers.length;
	const isAlone =
		against === version ||
		version === originalIn(records, experiment) ||
		!shown.against;
	if (isUnjudged && isAlone)
		return notJudgedAgainst(context, experiment, shown);
	if (call !== undefined) {
		const lines = callShownLines(shown, call);
		return lines
			? answerOf(
					context,
					"show",
					lines.join("\n"),
					[gbenchLine("show", address)],
					EXIT.done,
					{ call: shown.sample.calls[call - 1], ...sentData(shown, call) },
				)
			: refused(
					context,
					"show",
					`${address} has no call ${call}: ${plural(shown.sample.calls.length, "model call")} behind it`,
					[gbenchLine("show", address)],
				);
	}
	const next =
		experiment.state === "running"
			? experiment.setup.versions.length === 1
				? beforeFirstVersion(context, experiment)
				: nextVersionOn(context, version)
			: undefined;
	const lines = shownLines(records, shown, experiment);
	if (isUnjudged)
		lines.splice(2, 0, `  no judge has answered ${version} against ${against}`);
	return {
		...answerOf(
			context,
			"show",
			[
				...lines,
				// the original's outputs read: the rest of its cases, or how a first version is made
				...(next && experiment.setup.versions.length === 1
					? [`  ${next.how}`]
					: []),
			].join("\n"),
			[...(next ? [next.line] : []), `gbench show ${version}`],
			EXIT.done,
			caseData(shown),
		),
		...(version === originalIn(records, experiment)
			? caseOfOriginalPageOf(context, experiment.n, version, name)
			: shown.comparison && shown.pair
				? pageOf(context, shown.comparison, shown.pair.id)
				: {}),
	};
}

/** `v2/r1/1 is not judged against v1; it is against original`: no answer of that comparison, those there named (F45). */
function notJudgedAgainst(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	shown: CaseShown,
): VerbAnswer {
	const { version, case: name, replay, reference } = shown;
	const address = `${version}/${name}/${replay}`;
	const there = judgedAgainst(context.records, experiment, shown);
	return refused(
		context,
		"show",
		`${address} is not judged against ${reference}${there.length ? `; it is against ${there.join(", ")}` : ", nor against another yet"}`,
		there.length
			? there.map((each) => gbenchLine("show", address, "--against", each))
			: [gbenchLine("show", address)],
	);
}

/** One question of `show <version> --against <version>` as `--json` carries it: its words as the line says them, and its
 * counts (V8-4); each side's when the two were judged against the original alone. */
type AgainstQuestion = { question: string; by: "judge" | "check" } & (
	| { says: string; up: number; down: number; of: number }
	| { sides: Record<string, string | null> }
);

/** The version `--against` names. V8-2: `exp:<n>/v1` is the one `v1` is, read in this experiment; another one's is refused. */
function versionAgainst(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	typed: string,
): string | VerbAnswer {
	const [, of] = IN_EXPERIMENT.exec(typed) ?? [];
	return of && Number(of) !== experiment.n
		? refused(
				context,
				"show",
				`--against reads a version of exp:${experiment.n}, beside ${version}; ${typed} is exp:${of}'s`,
				[gbenchLine("show", `exp:${experiment.n}/${version}`)],
			)
		: versionIn(typed);
}

/** Two versions side by side: judged against each other where they were, else each against the original. */
function againstAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	against: string,
): VerbAnswer {
	const { records } = context;
	const original = originalIn(records, experiment);
	// V7-3: judged against each other either way round, read the same: the one judged against the other says its words
	const forward = comparisonOf(records, experiment, against, version);
	const between =
		forward ?? comparisonOf(records, experiment, version, against);
	const judgedOne = forward ? version : against;
	const betweenState = between && Compare.stateOf(records, between.n);
	// V6: judged against each other, each question carries its reason as show <version> says it
	const reasonOf =
		between && betweenState ? questionReasonsOf(records, between) : undefined;
	const direct = (betweenState?.verdicts ?? []).map(
		(each): AgainstQuestion => ({
			question: each.reading,
			by: answeredBy(each),
			says: [questionWordOf(each), reasonOf?.(each)]
				.filter(Boolean)
				.join(" · "),
			up: each.moved.up,
			down: each.moved.down,
			of: each.n,
		}),
	);
	const on = (a: string, b: string) => {
		const record = comparisonOf(records, experiment, a, b);
		return new Map(
			(record ? (Compare.stateOf(records, record.n)?.verdicts ?? []) : []).map(
				(each) => [
					each.reading,
					{ says: questionWordOf(each), by: answeredBy(each) },
				],
			),
		);
	};
	const [one, other] = [on(original, version), on(original, against)];
	const names = [...new Set([...one.keys(), ...other.keys()])];
	if (!names.length && !between)
		return refused(
			context,
			"show",
			`${version} and ${against} are not both judged`,
			[`gbench show ${version}`],
		);
	const apart = names.map(
		(name): AgainstQuestion => ({
			question: name,
			by: (one.get(name) ?? other.get(name))?.by ?? "judge",
			sides: {
				[version]: one.get(name)?.says ?? null,
				[against]: other.get(name)?.says ?? null,
			},
		}),
	);
	const questions = between ? direct : apart;
	return answerOf(
		context,
		"show",
		[
			`${version} against ${against}${between ? (forward ? "" : `, ${against} judged against ${version}`) : ", each judged against the original alone"}`,
			...questions.map((each) =>
				"says" in each
					? `  ${askedText({ ...each, name: each.question })}: ${forward ? "" : `${judgedOne} `}${each.says}`
					: `  ${askedText({ ...each, name: each.question })}: ${version} ${each.sides[version] ?? "not asked"} · ${against} ${each.sides[against] ?? "not asked"}`,
			),
			...identicalTexts(records, betweenState?.verdicts ?? [], against).map(
				(each) => `  ${each}`,
			),
			...(forward
				? judgedPageLines(
						records,
						experiment,
						forward,
						casesTableOf(records, experiment, forward),
						gbenchLine("show", version, "--against", against, "--lost"),
					)
				: []),
		].join("\n"),
		[`gbench show ${version}`],
		EXIT.done,
		{ judged: between !== undefined, version, against, questions },
	);
}
