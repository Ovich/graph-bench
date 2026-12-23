// `gbench start <file> [--dry-run]`: the file checked, and what it costs said; then the original replayed and its judges
// tried on it. Again after an edit: the questions changed are asked again of every version, on the replays there are. A
// change of the cases, the steps or the original's code is another experiment.
import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
	EXIT,
	type RubricChange,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { casesAsked } from "../cases";
import { Compare } from "../compare";
import { capGate } from "../cost";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { localTimeText } from "../lib/local-time";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { checkoutOf } from "../lib/repository";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import { Recording } from "../recording";
import type { ExperimentRecord, Records } from "../records";
import { ReplayEnded } from "../replay";
import { VersionRefused, Versions } from "../versions";
import { drafted, mostKeptGraphOf } from "./draft";
import {
	casesAskedOf,
	experimentAddress,
	judgedOf,
	originalIn,
	samplesOf,
} from "./experiment-state";
import {
	askedByStart,
	measuredFrom,
	rubricOfFile,
	takenAgain,
} from "./file-taken";
import {
	finalStepOf,
	finalUseLine,
	finalUseOf,
	questionsOf,
} from "./final-step";
import { offerLabels } from "./labels";
import { permissionsMissing } from "./permissions";
import {
	firstTriedFault,
	type Plan,
	planLines,
	recordAgainLines,
	recordMoreHints,
} from "./plan";
import { atOnceFirst } from "./rate-limit-room";
import { atOnceOf, REPLAYS } from "./replays";
import { replaysText } from "./replays-text";
import { rubricsOf } from "./rubric-history";
import {
	judgingAgentBeside,
	reaskedLines,
	scored,
	unreadTexts,
} from "./scored";
import { setAsideIn } from "./set-aside";
import { setupNoted } from "./setups";
import { splitOf } from "./split";
import { plannedOf } from "./start-planned";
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
				`start takes the experiment's file, or a graph to draft one for${most ? `; ${most.graph} has the most recorded, ${most.count}` : ""}`,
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
		// CLI decision 3: one preview spelling; the old one is refused as a renamed option is (V8-6), saying the new
		if (request.flags.check === true)
			return refused(context, "start", "--check is now --dry-run", [
				`${line} --dry-run`,
			]);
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

/** The cases a new experiment replays the original on at its start: what its readers, its judges and its final step are tried on. */
const CASES_AT_START = 1;
/** The count of cases the dry run prices as an example. */
const CASES_PRICED = 8;

/** What so many replays cost, each as one of the cases worked on does on average. */
const costOfReplays = ({ replayCost, split }: Plan, replays: number): number =>
	(replayCost / split.tuning.length) * replays;

/** What the start costs, what a case does on a version, for how many and for all; and what is left. */
function costLine(
	records: Records,
	plan: Plan,
	replays: number,
	held: ExperimentRecord | undefined,
): string {
	const all = plan.split.tuning.length;
	const missing = held
		? lackingOf(records, held, [originalIn(records, held)], replays)
		: CASES_AT_START * replays;
	const some = Math.min(CASES_PRICED, all);
	const priced = (cases: number) =>
		moneyText(costOfReplays(plan, cases * replays));
	return `  costs about ${moneyText(costOfReplays(plan, missing))} for the original at the start, then ${priced(1)} a case of a version${some < all ? `: ${priced(some)} with --cases ${some}, ${priced(all)} on all ${all}` : `, ${priced(all)} on all ${all}`}; as much again for the original on each case it has no replays of yet; never more than the budget: ${leftText(records)}`;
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
					`  about ${plural(judges, "judge")} a version, fewer with --cases <n>; the original is judged against itself too, once on each case`,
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
	const lacking = lackingOf(records, held, held.setup.versions, replays);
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
	const { planned, held } = plannedOf(context, path);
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
	const needed = costOfReplays(plan, CASES_AT_START * replays);
	const over = capGate(records, needed, "the original's replays");
	if (!held) setupNoted(records, context.folder, path, { plan, needed });
	// the person's yes is asked, never run by the agent alone (CLI decision 2)
	const isAsked = over && !held;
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
			...runsLines(plan, replays),
			...permissionLines(context, request, plan.read.workOn.graph),
			...elsewhere,
			...(over ? [`  started now it is refused: ${over.refused}`] : []),
			...(isAsked ? over.next.map((each) => `ask: ${each}`) : []),
		].join("\n"),
		isAsked
			? []
			: [
					...recordAgainLines(plan.recorded.refused),
					line,
					...recordMoreHints(plan),
				],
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

/** The experiment another checkout runs, which this start ends as it is, said; one whose folder is gone holds nothing. */
function runningElsewhere(
	{ records, folder }: VerbContext<Records>,
	path: string,
): string[] {
	const running = records.experiments.running();
	if (!running || running.setup.file.path === path) return [];
	const from = dirname(running.setup.file.path);
	const theirs = existsSync(from) ? checkoutOf(from)?.root : undefined;
	if (!theirs || theirs === checkoutOf(folder)?.root) return [];
	return [
		`  ${experimentAddress(running.n)} runs from another checkout, ${theirs}: "${running.question}"; it last did something at ${localTimeText(lastDoneAt(records, running))}. It ends as it is when this one starts, its results kept; its file started again goes on with it`,
	];
}

async function started(
	context: VerbContext<Records>,
	request: VerbRequest,
	path: string,
	again: string,
	ways: Ways,
): Promise<VerbAnswer> {
	const { records } = context;
	const { planned, held } = plannedOf(
		context,
		path,
		records.setups.get(path)?.chosen,
	);
	if ("refused" in planned)
		return refused(context, "start", planned.refused, [...planned.next, again]);
	const { plan } = planned;
	const replays = held?.setup.replays ?? REPLAYS;
	const over = capGate(
		records,
		held ? 0 : costOfReplays(plan, CASES_AT_START * replays),
		`the original's ${plural(CASES_AT_START * replays, "replay")}`,
	);
	if (over) return refused(context, "start", over.refused, over.next);
	// said at once, before anything is paid for; from here on each conversation has its side
	const taken = { ...plan, split: { ...plan.split, free: 0 } };
	const said = [
		...runningElsewhere(context, path),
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
		cases: casesAskedOf(experiment.setup, original),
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
	const [selfCheck] = await scored(context, judged, asked, again, ways.wait);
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
	const { tuning, test } = splitOf(records, cases, read.cases.balance);
	const made = records.experiments.add(read.see, {
		file: { path, read },
		replays,
		cases: { tuning, ...(test ? { test } : {}) },
		versions: [original.name],
		asked: { [original.name]: { cases: CASES_AT_START } },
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
