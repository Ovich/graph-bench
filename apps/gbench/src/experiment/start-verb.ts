// `gbench start <file> [--dry-run]`: the file checked, and what it costs said; then the original replayed and its judges
// tried on it. Again after an edit: the questions changed are asked again of every version, on the replays there are. A
// change of the cases, the steps or the original's code is another experiment.
import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
	EXIT,
	type ExperimentFile,
	type Rubric,
	type RubricChange,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { casesAsked } from "../cases";
import { Compare, type JudgedExperiment } from "../compare";
import { capGate } from "../cost";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { localTimeText } from "../lib/local-time";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { checkoutOf } from "../lib/repository";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import { Recording } from "../recording";
import type {
	ExperimentRecord,
	ExperimentSetup,
	Records,
	VersionRecord,
} from "../records";
import { ReplayEnded } from "../replay";
import { VersionRefused, Versions } from "../versions";
import { drafted, mostKeptGraphOf } from "./draft";
import {
	experimentAddress,
	experimentOfFile,
	judgedOf,
	originalIn,
	samplesOf,
} from "./experiment-state";
import {
	finalStepOf,
	finalUseLine,
	finalUseOf,
	questionsOf,
} from "./final-step";
import { judgedPairsOf } from "./judged-pairs";
import { offerLabels } from "./labels";
import { Overview } from "./overview";
import { permissionsMissing } from "./permissions";
import {
	firstTriedFault,
	type Plan,
	planLines,
	planOf,
	recordAgainLines,
} from "./plan";
import { atOnceFirst } from "./rate-limit-room";
import { atOnceOf, REPLAYS } from "./replays";
import { replaysText } from "./replays-text";
import { roundPlanLines, wavesAtStart } from "./round-plan";
import { keepWaveDrawn, waveLeftOpenOf } from "./round-run";
import { rubricsOf } from "./rubric-history";
import {
	type Compared,
	judgingAgentBeside,
	reaskedLines,
	scored,
	unreadTexts,
} from "./scored";
import { setAsideIn } from "./set-aside";
import { setupNoted } from "./setups";
import { splitOf } from "./split";
import { leftText, line } from "./verdict";
import { nextVersionOn, workFolderOf } from "./work-folder";
import { lackingOf, type Ways, withReplays, working } from "./working";

export const startVerbOf =
	(ways: Ways = {}) =>
	async (
		context: VerbContext<Records>,
		request: VerbRequest,
	): Promise<VerbAnswer> => {
		const [given, ...goal] = request.args;
		const asTyped = request.typed ?? given;
		if (!given || !asTyped) {
			// T85: the graph with the most kept runs proposed as a line, never drafted unnamed
			const most = mostKeptGraphOf(context);
			return refused(
				context,
				"start",
				`start takes the experiment's file, or a graph to draft one for${most ? `; ${most.graph} has the most kept, ${most.count}` : ""}`,
				[
					...(most ? [gbenchLine("start", most.graph)] : []),
					"gbench start --help",
				],
			);
		}
		// T39: a file not there from the caller's folder, but from the project root, is taken from there, and said
		const fromRoot = resolve(context.folder, asTyped);
		const isTakenFromRoot =
			!existsSync(resolve(context.folder, given)) &&
			statSync(fromRoot, { throwIfNoEntry: false })?.isFile() === true;
		const path = isTakenFromRoot ? fromRoot : resolve(context.folder, given);
		const typed = isTakenFromRoot ? pathFromCaller(context, path) : asTyped;
		const line = gbenchLine("start", typed);
		// CLI decision 3: one preview spelling; the old one says the new and exits 3, run it
		if (request.flags.check === true)
			return answerOf(
				context,
				"start",
				"--check is now --dry-run",
				[`${line} --dry-run`],
				EXIT.stillRunning,
			);
		if (!existsSync(path))
			return drafted(context, typed, path, goal.join(" ").trim());
		const answer =
			request.flags["dry-run"] === true
				? dryRun(context, request, path, line)
				: await working(
						context,
						"start",
						line,
						() => started(context, request, path, line, ways),
						{ wait: request.flags.wait },
					);
		return isTakenFromRoot
			? {
					...answer,
					text: `${asTyped} is not there from your folder: took ${typed}, from the project root\n${answer.text}`,
				}
			: answer;
	};

/** What an experiment of this file holds already, when nothing it is made of changed. */
function heldBy(
	records: Records,
	path: string,
	read?: ExperimentFile,
): ExperimentRecord | undefined {
	const found = experimentOfFile(records, path);
	const before = found?.setup.file.read;
	return !before ||
		!read ||
		(Bun.deepEquals(before.workOn, read.workOn) &&
			Bun.deepEquals(before.final, read.final) &&
			Bun.deepEquals(before.cases, read.cases) &&
			before.original === read.original)
		? found
		: undefined;
}

/** The file read against the project, the cases its experiment holds kept; `only`, those a dry run chose. */
function plannedOf(
	{ records, folder }: VerbContext<Records>,
	path: string,
	only?: readonly string[],
) {
	const first = planOf(records, folder, path, undefined, only);
	const held = "plan" in first && heldBy(records, path, first.plan.read);
	if (!held) return { planned: first, held: undefined, finished: undefined };
	const finished = finishedText(records, held);
	// T141: its pin went with it; measured from elsewhere now, it is another experiment (SH3-11), said
	if (
		finished &&
		"plan" in first &&
		!Versions.isSameCommit(held.setup.original, first.plan.original)
	)
		return {
			planned: planOf(records, folder, path, undefined, only, held.n),
			held: undefined,
			finished: undefined,
		};
	return {
		planned: planOf(records, folder, path, held.setup),
		held,
		finished,
	};
}

/** m7, SH3-11: one finish ended, a version confirmed or nothing, is never reopened by its file; one another start stopped goes on. */
function finishedText(
	records: Records,
	held: ExperimentRecord,
): string | undefined {
	const finished =
		held.state === "ended"
			? Overview.finishedWordsOf(records, held)
			: undefined;
	return finished
		? `${experimentAddress(held.n)} ended: ${finished}; its file starts it no more: another experiment takes other cases, steps or original`
		: undefined;
}

/** What shows the ended experiment, and how to start another. */
const FINISHED_NEXT = ["gbench show", "gbench start --help"];

/** What the original's replays cost, what each version does, and what is left. */
function costLine(
	records: Records,
	{ replayCost }: Plan,
	replays: number,
	held: ExperimentRecord | undefined,
): string {
	const missing = held
		? lackingOf(records, held, [originalIn(records, held)], replays) /
			held.setup.cases.tuning.length
		: replays;
	return `  costs about ${moneyText(replayCost * missing)} for the original, then ${moneyText(replayCost * replays)} a version; never more than the budget: ${leftText(records)}`;
}

/** `14 cases of the 7 worked conversations × 3 replays = 42 a version, the 6 conversations held back apart, replays 4 at a
 * time, up to 8 (adaptive), about 9 min` (the product said, D; T148): as long as the recorded steps took, side by side as
 * many as are sent at first. */
function timeLine(
	folder: string,
	{ split, replayMs }: Plan,
	replays: number,
): string {
	const most = atOnceOf(folder);
	const first = atOnceFirst(most);
	const count = split.tuning.length * replays;
	const minutes = (replayMs * replays) / Math.min(first, count) / 60_000;
	const about = !replayMs
		? ""
		: minutes < 1
			? ", under a minute"
			: `, about ${Math.round(minutes)} min`;
	const held = split.heldBack
		? `, the ${plural(split.heldBack, "conversation")} held back apart`
		: "";
	return `  ${plural(split.tuning.length, "case")} of the ${plural(split.workedOn, "worked conversation")} × ${plural(replays, "replay")} = ${count} a version${held}, replays ${first} at a time, up to ${most} (adaptive)${about}`;
}

/** What every version costs beside money: the steps that run for real, and the judges. */
function runsLines({ read, original, split }: Plan, replays: number): string[] {
	const isRunOn = finalStepOf(read) !== undefined;
	const steps = [
		...new Set([
			read.workOn.step ?? read.workOn.graph,
			...(isRunOn ? read.safeToReplay : []),
		]),
	];
	const judges = Compare.judgesFor(
		questionsOf(read),
		split.tuning.length * replays,
	);
	return [
		`  ${steps.join(", ")} ${steps.length > 1 ? "run" : "runs"} for real on ${original}, the original, and on each version`,
		...(judges
			? [
					`  about ${plural(judges, "judge")} a version, twice that for one built on another`,
				]
			: []),
	];
}

function permissionLines(
	context: VerbContext<Records>,
	{ agentConfig, agentCommand }: VerbRequest,
	graph?: string,
): string[] {
	const { records, folder } = context;
	if (!agentConfig) return [];
	const work = workFolderOf(context, graph);
	const missing = permissionsMissing(
		{ folder, configFolder: agentConfig },
		{
			judges: Compare.judgesFolder(records.project),
			...(existsSync(Compare.formerJudgesFolder(records.project))
				? { formerJudges: Compare.formerJudgesFolder(records.project) }
				: {}),
			work,
			typed: pathFromCaller(context, work),
		},
		agentCommand,
	);
	return missing.length
		? [
				`  to go on alone, these need the person's leave, in their settings: ${missing.join(", ")}`,
			]
		: [];
}

/** How many chances a version had to read better there: the versions tried, and each change of the questions. */
const triedIn = (held: ExperimentRecord | undefined): number =>
	held ? held.setup.versions.length - 1 + rubricsOf(held.setup).length - 1 : 0;

/**
 * The comparisons start asks: the original against itself, and each version judged and not set aside against the
 * original and against the version it was built on.
 */
function askedByStart(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	judged: JudgedExperiment,
): { versions: string[]; asked: Compared[] } {
	const at = Versions.at(context);
	const original = originalIn(context.records, experiment);
	const setAside = setAsideIn(experiment);
	const versions = experiment.setup.versions.filter(
		(name) =>
			name !== original &&
			!setAside.has(name) &&
			judged.samplesOf(name, false).length,
	);
	return {
		versions,
		asked: versions.length
			? versions.flatMap((version, index) => {
					// a round left open keeps its wave: what it holds judged again there, never against its parent
					const wave = waveLeftOpenOf(context.records, experiment, version);
					if (!wave)
						return judgedPairsOf(at, experiment, version, {
							withSelfCheck: index === 0,
						});
					return [
						...(index === 0 ? [{ a: original, b: original }] : []),
						{ a: original, b: version, wave },
					];
				})
			: [{ a: original, b: original }],
	};
}

/**
 * T49, V5-5: what the file changes of a held experiment's questions asks again on the replays it keeps, counted as start
 * counts it: the same comparisons, judged by the questions of the file as it is now; the replays still lacking.
 */
function askedAgainLines(
	context: VerbContext<Records>,
	held: ExperimentRecord | undefined,
	{ read, references }: Plan,
	replays: number,
): string[] {
	if (!held) return [];
	const { records } = context;
	const asNow = {
		...held,
		setup: { ...held.setup, rubric: rubricOfFile(read, context.clock()) },
	};
	const judged = judgedOf(records, asNow, references);
	// a round left open sends none of its replays at a re-ask
	const lacking = lackingOf(
		records,
		held,
		held.setup.versions.filter(
			(version) => !waveLeftOpenOf(records, held, version),
		),
		replays,
	);
	return reaskedLines(
		context,
		judged,
		askedByStart(context, asNow, judged).asked,
		lacking,
	).map((each) => `  ${each}`);
}

function dryRun(
	context: VerbContext<Records>,
	request: VerbRequest,
	path: string,
	line: string,
): VerbAnswer {
	// T131: a case-tags script changed since the cases were tagged re-tags them before the pool is read
	Recording.retagForChangedProgram(context.records);
	const { planned, held, finished } = plannedOf(context, path);
	const { records } = context;
	if ("refused" in planned) {
		if (!held) setupNoted(records, context.folder, path);
		return refused(
			context,
			"start",
			[planned.refused, ...permissionLines(context, request)].join("\n"),
			[...planned.next, `${line} --dry-run`],
		);
	}
	const { plan } = planned;
	const replays = held?.setup.replays ?? REPLAYS;
	const elsewhere = runningElsewhere(context, path);
	const needed = plan.replayCost * replays;
	// T141: start's own refusal of a finished experiment, said as start would say it
	const over =
		(finished ? { refused: finished, next: FINISHED_NEXT } : undefined) ??
		elsewhere ??
		capGate(records, needed, "the original's replays");
	if (!held) setupNoted(records, context.folder, path, { plan, needed });
	// the person's yes is asked, never run by the agent alone (CLI decision 2)
	const isAsked = over && !elsewhere && !held;
	return answerOf(
		context,
		"start",
		[
			...planLines(
				plan,
				triedIn(held),
				true,
				// V5-7: said beside the mix, and taken only by an answer that says it
				Recording.takeRetaggedUnsaid(records),
			),
			...askedAgainLines(context, held, plan, replays),
			costLine(records, plan, replays, held),
			timeLine(context.folder, plan, replays),
			// SQ14: the round in waves, as start fixes it (sequential-testing §3.2)
			...roundPlanLines(
				plan,
				wavesAtStart(
					records,
					plan.read,
					plan.recorded.cases,
					plan.split.tuning,
				),
				replays,
				triedIn(held),
			),
			...runsLines(plan, replays),
			...permissionLines(context, request, plan.read.workOn.graph),
			...(over ? [`  started now it is refused: ${over.refused}`] : []),
			...(isAsked ? over.next.map((each) => `ask: ${each}`) : []),
		].join("\n"),
		isAsked
			? []
			: over && (elsewhere || finished)
				? over.next
				: [...recordAgainLines(plan.recorded.refused), line],
		EXIT.done,
		{
			cases: plan.recorded.cases.map(({ name }) => name),
			heldBack: plan.split.test ?? [],
			leftOut: plan.recorded.silent,
			refused: plan.recorded.refused,
		},
	);
}

/** When an experiment last replayed or judged anything; when it began, before that. */
function lastDoneAt(
	records: Records,
	{ n, opened, setup }: ExperimentRecord,
): string {
	return [
		opened,
		...records.comparisons.of(n).map(({ at }) => at),
		...setup.versions.flatMap((version) =>
			samplesOf(records, n, version).map(({ at }) => at),
		),
	]
		.sort()
		.at(-1) as string;
}

/** The experiment another checkout runs, which this start would end: why not, and what lifts it. One whose folder is gone holds nothing. */
function runningElsewhere(
	{ records, folder }: VerbContext<Records>,
	path: string,
): { refused: string; next: string[] } | undefined {
	const running = records.experiments.running();
	if (!running || running.setup.file.path === path) return undefined;
	const from = dirname(running.setup.file.path);
	const theirs = existsSync(from) ? checkoutOf(from)?.root : undefined;
	if (!theirs || theirs === checkoutOf(folder)?.root) return undefined;
	return {
		refused: `${experimentAddress(running.n)} runs from another checkout, ${theirs}: "${running.question}"; it last did something at ${localTimeText(lastDoneAt(records, running))}. One runs at a time, and starting here would end it`,
		next: [
			`once nobody works on it there, end it, free: gbench finish, run in ${theirs}`,
		],
	};
}

async function started(
	context: VerbContext<Records>,
	request: VerbRequest,
	path: string,
	again: string,
	ways: Ways,
): Promise<VerbAnswer> {
	const { records } = context;
	const { planned, held, finished } = plannedOf(
		context,
		path,
		records.setups.get(path)?.chosen,
	);
	if ("refused" in planned)
		return refused(context, "start", planned.refused, [...planned.next, again]);
	if (finished) return refused(context, "start", finished, FINISHED_NEXT);
	const { plan } = planned;
	const replays = held?.setup.replays ?? REPLAYS;
	const over = capGate(
		records,
		held ? 0 : plan.replayCost * replays,
		`the original's ${plural(plan.split.tuning.length * replays, "replay")}`,
	);
	if (over) return refused(context, "start", over.refused, over.next);
	const elsewhere = runningElsewhere(context, path);
	if (elsewhere)
		return refused(context, "start", elsewhere.refused, elsewhere.next);
	// said at once, before anything is paid for; from here on each conversation has its side
	const taken = { ...plan, split: { ...plan.split, free: 0 } };
	const said = [
		...planLines(taken, triedIn(held)),
		costLine(records, plan, replays, held),
		...runsLines(plan, replays),
		...permissionLines(context, request, plan.read.workOn.graph),
		// T85: said at once, as the judging agent is launched beside the line: a line past its bound says nothing after
		judgingAgentBeside(),
		...(plan.recorded.grew
			? [
					`  the pool grew since the dry run: its list is pinned; ${plural(plan.recorded.grew, "case")} more would be chosen now, in another experiment`,
				]
			: []),
	];
	for (const each of said) context.say?.(each);
	const undo = held ? undefined : undoneStart(records, path);
	const { experiment, changes } = await (held
		? takenAgain(context, held, plan)
		: begun(context, plan, replays)
	).catch((error) => {
		undo?.(error);
		throw error;
	});
	const original = originalIn(records, experiment);
	// the first run of each case on to the final step, before any other: what is improved may never be seen there
	const useLines = () => {
		const use = finalUseOf(records, experiment);
		return use ? [line("final step", finalUseLine(use))] : [];
	};
	const faultOnFirstTried = firstTriedFault(records, plan);
	const done = await withReplays(context, ways, {
		experiment,
		versions: [original],
		againLine: again,
		...(faultOnFirstTried ? { faultOnFirstTried } : {}),
		...(finalStepOf(plan.read)
			? {
					onFirstOfEach: () => {
						for (const each of useLines()) context.say?.(each);
					},
				}
			: {}),
	}).catch((error) => {
		undo?.(error, experiment);
		throw error;
	});
	if (done.sent)
		context.say?.(
			`  the original: ${replaysText(done)}; its outputs wait for the judging agent`,
		);
	const judged = judgedOf(records, experiment, plan.references);
	const setAside = setAsideIn(experiment);
	const { versions, asked } = askedByStart(context, experiment, judged);
	const drawn = await scored(context, judged, asked, again, ways.wait);
	for (const each of drawn) keepWaveDrawn(records, experiment.n, each);
	const [selfCheck] = drawn;
	offerLabels(records, experiment);
	const next = versions.at(-1);
	const nextVersion = nextVersionOn(context, original);
	const [askedAgain, dropped] = [false, true].map((isDropped) =>
		changes
			.filter(({ what }) => (what === "dropped") === isDropped)
			.map(({ name }) => name),
	) as [string[], string[]];
	return answerOf(
		context,
		"start",
		[
			`${experimentAddress(experiment.n)} ${held ? "goes on" : "started"}: ${plan.read.see}`,
			...(context.say ? [] : said),
			...(askedAgain.length
				? [
						`  asked again of every version${setAside.size ? ` but those set aside, ${[...setAside].join(", ")}` : ""}: ${askedAgain.join(", ")}`,
					]
				: []),
			...(dropped.length ? [`  asked no more: ${dropped.join(", ")}`] : []),
			`  the original: ${replaysText(done)}${crashedText(done.crashed)}`,
			...useLines(),
			...(selfCheck
				? [
						...unreadTexts(selfCheck).map((each) => `  ${each}`),
						...judgesLines(records, selfCheck.n),
					]
				: []),
			...(next ? [] : [`  ${nextVersion.how}`]),
			...versionCopiesSaidOnce(records),
		].join("\n"),
		[next ? `gbench show ${next}` : nextVersion.line],
		EXIT.done,
		{ experiment: experiment.n },
	);
}

/** T72: said once a project, at the start that made the first: the versions' copies are worktrees of the person's repository. */
function versionCopiesSaidOnce(records: Records): string[] {
	const said = "said:version-worktrees";
	if (records.meta.get(said)) return [];
	records.meta.set(said, "yes");
	return [
		`  versions live as git worktrees of your repo under ${join(records.project.recordsFolder, "versions")}; the bench removes each one unused for 14 days that no running experiment needs`,
	];
}

export const crashedText = (crashed: readonly { id: string; why: string }[]) =>
	crashed.length
		? ` · ${crashed.length} failed, and count: ${[...new Set(crashed.map(({ why }) => why))].slice(0, 2).join("; ")}`
		: "";

/** How far the judges agree with themselves on the original: shown the other way round, or asked twice. */
function judgesLines(records: Records, n: number): string[] {
	const said = (Compare.stateOf(records, n)?.verdicts ?? []).flatMap(
		({ reading, selfCheck }) =>
			selfCheck?.agreement?.of
				? [
						`${reading} ${selfCheck.agreement.count} of ${selfCheck.agreement.of}${selfCheck.state === "fails" ? " (they contradict themselves: word it anew)" : ""}`,
					]
				: [],
	);
	return said.length
		? [`  the judges agree with themselves: ${said.join(" · ")}`]
		: [];
}

const rubricOfFile = (read: ExperimentFile, at: Date): Rubric => ({
	criteria: questionsOf(read),
	at: at.toISOString(),
});

/** A new experiment: its cases kept and split, its original pinned; the one that ran ends, its results stay. */
async function begun(
	context: VerbContext<Records>,
	{ path, read }: Plan,
	replays: number,
): Promise<{ experiment: ExperimentRecord; changes: RubricChange[] }> {
	const { records, folder } = context;
	// the dry run's list, whatever the pool kept since (CLI decision 3)
	const only = records.setups.get(path)?.chosen;
	const original = await measuredFrom(context, read.original ?? "HEAD");
	const { cases } = casesAsked(records, folder, read.workOn, read.cases, {
		...Versions.dataVersionAt(folder, original.commit, "the original"),
		versionName: "the original",
		isKept: true,
		...(only ? { only } : {}),
	});
	records.setups.drop(path);
	const { tuning, test } = splitOf(records, cases);
	const made = records.experiments.add(read.see, {
		file: { path, read },
		replays,
		cases: { tuning, ...(test ? { test } : {}) },
		waves: wavesAtStart(records, read, cases, tuning).plan,
		versions: [original.name],
		original: original.commit,
		rubric: rubricOfFile(read, context.clock()),
	});
	return { experiment: made, changes: [] };
}

/**
 * A start refused before its first replay kept anything leaves nothing (V2-7): the experiment it made gone, the one that ran
 * running again, its setup kept. Replays sent and lost are the experiment's: told, and the same line goes on.
 */
function undoneStart(records: Records, path: string) {
	const running = records.experiments.running();
	const setup = records.setups.get(path);
	return (error: unknown, made?: ExperimentRecord) => {
		const isRefused =
			error instanceof ReplayEnded || error instanceof VersionRefused;
		if (!isRefused || (made && records.experiments.held(made.n).length)) return;
		if (made) records.experiments.remove(made.n);
		if (running) records.experiments.state(running.n, "running");
		if (setup) records.setups.put(setup);
	};
}

/** The original as that commit. The experiment that ran ends first: one that runs is measured from its own original. */
async function measuredFrom(
	context: VerbContext<Records>,
	ref: string,
	but?: number,
): Promise<VersionRecord> {
	const { experiments } = context.records;
	for (const { n, state } of experiments.list())
		if (state !== "ended" && n !== but) experiments.state(n, "ended");
	return await Versions.pinOriginal(Versions.at(context), ref);
}

/**
 * V5-m13: questions whose readers alone changed and that ask the judges nothing again of the kept replays are the same
 * questions: no new set, so no change of the questions counts against a result. A check changed is never: it is no
 * judgment, its results are counted again whatever the judges are asked.
 */
function isReadingTheSame(
	context: VerbContext<Records>,
	held: ExperimentRecord,
	rubric: ExperimentSetup["rubric"],
	references: Plan["references"],
): boolean {
	const { records } = context;
	const changes =
		rubricsOf({ ...held.setup, rubrics: [held.setup.rubric, rubric] }).at(-1)
			?.changes ?? [];
	if (!changes.every(({ what }) => what === "reader changed")) return false;
	const asNow = { ...held, setup: { ...held.setup, rubric } };
	const judged = judgedOf(records, asNow, references);
	return askedByStart(context, asNow, judged)
		.asked.flatMap((each) => Compare.notCountedNow({ records }, judged, each))
		.every(({ asked }) => asked === 0);
}

/** The same experiment, its file taken as it is now: questions changed are a new set, and asked again. */
async function takenAgain(
	context: VerbContext<Records>,
	held: ExperimentRecord,
	{ path, read, references }: Plan,
): Promise<{ experiment: ExperimentRecord; changes: RubricChange[] }> {
	const { records } = context;
	const { n, setup } = held;
	// another experiment may have moved it since
	await measuredFrom(context, setup.original, n);
	const rubric = rubricOfFile(read, context.clock());
	const isSame =
		Bun.deepEquals(
			JSON.parse(JSON.stringify(rubric.criteria)),
			setup.rubric.criteria,
		) || isReadingTheSame(context, held, rubric, references);
	const taken: ExperimentSetup = {
		...setup,
		file: { path, read },
		...(isSame
			? {}
			: { rubric, rubrics: [...(setup.rubrics ?? [setup.rubric]), rubric] }),
	};
	records.experiments.setup(n, taken);
	records.experiments.question(n, read.see);
	if (records.experiments.running()?.n !== n)
		records.experiments.state(n, "running");
	return {
		experiment: records.experiments.get(n) as ExperimentRecord,
		changes: isSame ? [] : (rubricsOf(taken).at(-1)?.changes ?? []),
	};
}
