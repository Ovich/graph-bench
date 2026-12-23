// `gbench start <file> [--dry-run]`: the file checked, and what a case costs said; then the experiment open, nothing
// replayed: each `try` says on how many cases. Again after an edit: the questions changed are asked again of every
// version, on the replays there are. A change of the cases, the steps or the original's code is another experiment.
import { existsSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
	EXIT,
	type RubricChange,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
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
import { drafted, mostKeptGraphOf } from "./draft";
import {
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
import { finalStepOf, questionsOf } from "./final-step";
import { offerLabels } from "./labels";
import { permissionsMissing } from "./permissions";
import { type Plan, planLines, recordAgainLines } from "./plan";
import { atOnceFirst } from "./rate-limit-room";
import { atOnceOf, REPLAYS } from "./replays";
import { judgingAgentBeside, reaskedLines, scored } from "./scored";
import { setAsideIn } from "./set-aside";
import { setupNoted } from "./setups";
import { plannedOf } from "./start-planned";
import { leftText } from "./verdict";
import { nextVersionOn, workFolderOf } from "./work-folder";
import { lackingOf, type Ways, working } from "./working";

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

/** The count of cases the dry run prices as an example. */
const CASES_PRICED = 8;

/** The original and one version, on a case neither has a replay of yet. */
const sidesAtFirst = 2;

/** What a case costs, for one version and with the original, and how long; and what is left. */
function costLine(
	records: Records,
	folder: string,
	{ recorded, replayCost, replayMs }: Plan,
): string {
	const some = Math.min(CASES_PRICED, recorded.listed.length);
	const count = some * REPLAYS * sidesAtFirst;
	const minutes =
		(replayMs * count) /
		Math.min(atOnceFirst(atOnceOf(folder)), count) /
		60_000;
	const about = !replayMs
		? ""
		: minutes < 1
			? ", under a minute"
			: `, about ${Math.round(minutes)} min`;
	return `  a case costs about ${moneyText(replayCost * REPLAYS)} a version (${plural(REPLAYS, "replay")}), and as much for the original the first time: --cases ${some} about ${moneyText(replayCost * count)}${about}, then ${moneyText(replayCost * some * REPLAYS)} for each other version; never more than the budget: ${leftText(records)}`;
}

/** What every version costs beside money: the steps that run for real, and the judges. */
function runsLines({ read, original, recorded }: Plan): string[] {
	const isRunOn = finalStepOf(read) !== undefined;
	const steps = [
		...new Set([
			read.workOn.step ?? read.workOn.graph,
			...(isRunOn ? read.safeToReplay : []),
		]),
	];
	const some = Math.min(CASES_PRICED, recorded.listed.length);
	const judges = Compare.judgesFor(questionsOf(read), some * REPLAYS);
	return [
		`  ${steps.join(", ")} ${steps.length > 1 ? "run" : "runs"} for real on ${original}, the original, and on each version`,
		...(judges
			? [
					`  about ${plural(judges, "judge")} a version with --cases ${some}; the original is judged against itself too, once on each case`,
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

/**
 * T49, V5-5: what the file changes of a held experiment's questions asks again on the replays it keeps, counted as start
 * counts it: the same comparisons, judged by the questions of the file as it is now; the replays still lacking.
 */
function askedAgainLines(
	context: VerbContext<Records>,
	held: ExperimentRecord | undefined,
	{ read, references }: Plan,
): string[] {
	if (!held) return [];
	const { records } = context;
	const asNow = {
		...held,
		setup: { ...held.setup, rubric: rubricOfFile(read, context.clock()) },
	};
	const judged = judgedOf(records, asNow, references);
	const lacking = lackingOf(records, held, held.setup.versions);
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
	const elsewhere = runningElsewhere(context, path);
	const needed = plan.replayCost * REPLAYS * sidesAtFirst;
	const over = capGate(records, needed, "one case");
	if (!held) setupNoted(records, context.folder, path, { plan, needed });
	// the person's yes is asked, never run by the agent alone (CLI decision 2)
	const isAsked = over && !held;
	return answerOf(
		context,
		"start",
		[
			...planLines(
				plan,
				true,
				// V5-7: taken only by an answer that says it
				Recording.takeRetaggedUnsaid(records),
			),
			...askedAgainLines(context, held, plan),
			costLine(records, context.folder, plan),
			...runsLines(plan),
			...permissionLines(context, request, plan.read.workOn.graph),
			...elsewhere,
			...(over ? [`  tried now it is refused: ${over.refused}`] : []),
			...(isAsked ? over.next.map((each) => `ask: ${each}`) : []),
		].join("\n"),
		isAsked ? [] : [...recordAgainLines(plan.recorded.refused), line],
		EXIT.done,
		{
			cases: plan.recorded.listed.map(({ name }) => name),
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
	const { planned, held } = plannedOf(context, path);
	if ("refused" in planned)
		return refused(context, "start", planned.refused, [...planned.next, again]);
	const { plan } = planned;
	const said = [
		...runningElsewhere(context, path),
		...planLines(plan),
		costLine(records, context.folder, plan),
		...runsLines(plan),
		...permissionLines(context, request, plan.read.workOn.graph),
	];
	for (const each of said) context.say?.(each);
	const { experiment, changes } = await (held
		? takenAgain(context, held, plan)
		: begun(context, plan));
	const judged = judgedOf(records, experiment, plan.references);
	const setAside = setAsideIn(experiment);
	const { versions, asked } = askedByStart(context, experiment, judged);
	// questions changed are asked of what is replayed already; a new experiment has nothing yet
	if (asked.length) {
		// T85: said at once, as the judging agent is launched beside the line: a line past its bound says nothing after
		context.say?.(judgingAgentBeside());
		await scored(context, judged, asked, again, ways.wait);
		offerLabels(records, experiment);
	}
	const next = versions.at(-1);
	const nextVersion = nextVersionOn(context, originalIn(records, experiment));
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
			...(held
				? []
				: [
						`  nothing replayed yet: each try says on how many of its ${plural(plan.recorded.listed.length, "case")}, --cases <n>, or which`,
					]),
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

/** A new experiment: its original pinned, its cases in the one order they are taken in; the one that ran ends, its results stay. */
async function begun(
	context: VerbContext<Records>,
	{ path, read, recorded }: Plan,
): Promise<{ experiment: ExperimentRecord; changes: RubricChange[] }> {
	const { records } = context;
	const running = records.experiments.running();
	const original = await measuredFrom(context, read.original ?? "HEAD").catch(
		(error) => {
			// refused, it leaves the one that ran running
			if (running) records.experiments.state(running.n, "running");
			throw error;
		},
	);
	records.setups.drop(path);
	const made = records.experiments.add(read.see, {
		file: { path, read },
		replays: REPLAYS,
		cases: { tuning: [], order: recorded.listed.map(({ name }) => name) },
		versions: [original.name],
		original: original.commit,
		rubric: rubricOfFile(read, context.clock()),
	});
	return { experiment: made, changes: [] };
}
