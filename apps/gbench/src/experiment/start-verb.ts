// `gbench start <file>`: an experiment opens on a goal, a graph or its step, and the commit its versions are measured from;
// no run, no question needed, nothing sent (runs-cases-waves#D3). Its cases are those its file lists. Typed again while it
// runs, it reads the file anew and goes on; another step, final step or original, or one that ended, and a new one opens.
import { existsSync, readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import {
	EXIT,
	type ExperimentFile,
	judgedTakenOutWords,
	type RubricChange,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Cases, earlierRunsLeftOut } from "../cases";
import { Compare, judgedTakenOut } from "../compare";
import { Discovery } from "../discovery";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { Runs } from "../runs";
import { Versions } from "../versions";
import { beforeFirstVersion } from "./before-first-version";
import { casesKept, filledBeforeLines } from "./case-naming";
import { drafted, mostKeptGraphOf } from "./draft";
import { readExperimentFile } from "./experiment-file";
import {
	isSameExperiment,
	measuredFrom,
	rubricOfFile,
	takenAgain,
} from "./file-taken";
import { permissionsMissing } from "./permissions";
import { askedLines, noGradeLines, type Plan, planOf } from "./plan";
import {
	casesThere,
	LIST_LINE,
	listText,
	noRunText,
} from "./reading/cases-listed";
import { experimentAddress, samplesOf } from "./reading/experiment-state";
import { questionsOf } from "./reading/final-step";
import { setupNoted } from "./setup-noted";
import { whoReadsWhat } from "./who-reads-what";
import { keepProposedFolder, workFolderOf } from "./work-folder";
import { working } from "./working";

export async function startVerb(
	context: VerbContext<Records>,
	request: VerbRequest,
): Promise<VerbAnswer> {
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
	if (!existsSync(path))
		return drafted(context, typed, path, goal.join(" ").trim());
	const answer = await working(
		context,
		"start",
		line,
		() => started(context, request, path, line),
		{ wait: request.flags.wait },
	);
	return isTakenFromRoot
		? {
				...answer,
				text: `${asTyped} is not there from your folder: took ${typed}, from the project root\n${answer.text}`,
			}
		: answer;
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

/** The running experiment this file goes on with: its own, asking for the same step, final step and original. */
function runningOf(
	{ records, folder }: VerbContext<Records>,
	path: string,
): ExperimentRecord | undefined {
	const running = records.experiments.running();
	if (running?.setup.file.path !== path) return undefined;
	const { file } = readExperimentFile(readFileSync(path, "utf8"));
	return file && isSameExperiment(folder, running.setup, file)
		? running
		: undefined;
}

async function started(
	context: VerbContext<Records>,
	request: VerbRequest,
	path: string,
	again: string,
): Promise<VerbAnswer> {
	const { records, folder } = context;
	const held = runningOf(context, path);
	const planned = await (held
		? planOf(records, folder, path, held.setup)
		: planOf(records, folder, path, undefined, (graph) =>
				Discovery.stepsServed(Runs.discoveryOf(context), graph),
			));
	if ("refused" in planned) {
		if (!held) setupNoted(records, folder, path);
		return refused(
			context,
			"start",
			// the fault last, where it is read
			[...permissionLines(context, request), planned.refused].join("\n"),
			[...planned.next, again],
		);
	}
	const { plan } = planned;
	const long = longNameText(plan.read);
	// one that goes on keeps its replays: told, never held up
	if (long && !held) return refused(context, "start", long, [again]);
	const { experiment, changes, ended } = held
		? { ...(await takenAgain(context, held, plan)), ended: undefined }
		: await begun(context, plan);
	const there = casesThere(records, experiment);
	const cases = Cases.named(records, experiment.n, there.order);
	const hasRuns = there.order.length > 0;
	const left = noRunText(there);
	const newest = experiment.setup.versions.findLast(
		(name) => samplesOf(records, experiment.n, name).length,
	);
	const changed = changes.flatMap(({ what, name }) =>
		what === "dropped" ? [] : [name],
	);
	const dropped = changes.flatMap(({ what, name }) =>
		what === "dropped" ? [name] : [],
	);
	keepProposedFolder(context);
	const first = beforeFirstVersion(context, experiment);
	const answer = answerOf(
		context,
		"start",
		[
			[
				`${experimentAddress(experiment.n)} ${held ? "goes on" : "opened"}`,
				measuredFromText(folder, plan.original),
				listText(there),
			].join(" · "),
			...(ended
				? [`  ${experimentAddress(ended.n)} ends, its results kept`]
				: []),
			...(left
				? [`  ${left}: run each, then gbench case names its run`]
				: hasRuns
					? []
					: ["  name the cases under cases:, each with what it should show"]),
			...filledBeforeLines(records, experiment).map((each) => `  ${each}`),
			...earlierRunsLeftOut(records, cases).map((each) => `  ${each}`),
			...experiment.setup.versions.flatMap((name) => {
				const names = judgedTakenOut(records, experiment.n, name);
				return names.length ? [`  ${name}: ${judgedTakenOutWords(names)}`] : [];
			}),
			...(questionsOf(plan.read).length
				? [...askedLines(plan.read), ...noGradeLines(plan.read)]
				: ["  no rubric yet: replays run, nothing is judged"]),
			...(changed.length
				? [
						`  changed: ${changed.join(", ")}: asked of a version when it is tried again, on the replays kept`,
					]
				: []),
			...(dropped.length ? [`  asked no more: ${dropped.join(", ")}`] : []),
			...plan.told.map((each) => `  ${each}`),
			...[
				whoReadsWhat(questionsOf(plan.read), { common: plan.read.read }),
			].flatMap((each) => (each ? [`  ${each}`] : [])),
			...(questionsOf(plan.read).some(({ grader }) => grader !== "programmatic")
				? [
						"  judged by the judging panel alone, which gbench try starts by itself: launch no judge yourself",
					]
				: []),
			...(long ? [`  ${long}`] : []),
			...(hasRuns && !newest && !left ? [`  ${first.how}`] : []),
		].join("\n"),
		[
			!hasRuns
				? LIST_LINE
				: newest
					? gbenchLine(changed.length ? "try" : "show", newest)
					: first.line,
		],
		EXIT.done,
		{ experiment: experiment.n },
	);
	const { pageUrl } = context;
	return pageUrl
		? {
				...answer,
				page: `${pageUrl}#${experimentAddress(experiment.n)}`,
			}
		: answer;
}

/** Five words are asked for; from here on it is a sentence, no name. */
const LONG_NAME = 9;

/** An experiment's name is read in a list and over every page of it. */
function longNameText({ see }: ExperimentFile): string | undefined {
	const count = see.trim().split(/\s+/).length;
	return count >= LONG_NAME
		? `see: is the experiment's name on the page, and this one has ${count} words: say it in five at most, such as "Replies say when orders arrive"; the whole sentence goes in a comment over it`
		: undefined;
}

/** `measured from 9b81f20, 12 commits ago`; the commit alone where this folder's branch doesn't hold it. */
function measuredFromText(folder: string, commit: string): string {
	const since = Versions.commitsSince(folder, commit);
	const when =
		since === undefined
			? ""
			: since
				? `, ${plural(since, "commit")} ago`
				: ", today's commit";
	return `measured from ${commit.slice(0, 7)}${when}`;
}

/** A new experiment: its original pinned; the one that ran in its place ends, its results stay. */
async function begun(
	context: VerbContext<Records>,
	{ path, read, fills }: Plan,
): Promise<{
	experiment: ExperimentRecord;
	changes: RubricChange[];
	ended?: ExperimentRecord;
}> {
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
	casesKept(records, fills);
	const made = records.experiments.add(read.see, {
		file: { path, read },
		versions: [original.name],
		original: original.commit,
		rubric: rubricOfFile(read, context.clock()),
		...(records.project.place ? { place: records.project.place } : {}),
	});
	return {
		experiment: made,
		changes: [],
		...(running ? { ended: running } : {}),
	};
}
