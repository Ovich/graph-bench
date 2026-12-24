// `gbench start <file>`: an experiment opens on a goal, a graph or its step, and the commit its versions are measured from;
// no case, no question, nothing sent (runs-cases-waves#D3). What is played after is its cases. Typed again while it runs,
// it goes on; another step, final step or original, or one that ended, and a new one opens.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	EXIT,
	type RubricChange,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { conversationsPlayed } from "../cases";
import { Compare } from "../compare";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { localTimeText } from "../lib/local-time";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { Versions } from "../versions";
import { noneTaggedText, playNext } from "./cases-picked";
import { drafted, mostKeptGraphOf } from "./draft";
import { readExperimentFile } from "./experiment-file";
import { experimentAddress, originalIn, samplesOf } from "./experiment-state";
import {
	isSameExperiment,
	measuredFrom,
	rubricOfFile,
	takenAgain,
} from "./file-taken";
import { questionsOf } from "./final-step";
import { permissionsMissing } from "./permissions";
import { askedLines, type Plan, planOf } from "./plan";
import { setupNoted } from "./setups";
import { nextVersionOn, workFolderOf } from "./work-folder";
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
	const planned = planOf(records, folder, path, held?.setup);
	if ("refused" in planned) {
		if (!held) setupNoted(records, folder, path);
		return refused(
			context,
			"start",
			[planned.refused, ...permissionLines(context, request)].join("\n"),
			[...planned.next, again],
		);
	}
	const { plan } = planned;
	const { workOn, cases } = plan.read;
	const { experiment, changes, ended } = held
		? { ...(await takenAgain(context, held, plan)), ended: undefined }
		: await begun(context, plan);
	const conversations = conversationsPlayed(records, workOn, cases, {
		openedAt: experiment.opened,
	}).length;
	const newest = experiment.setup.versions.findLast(
		(name) => samplesOf(records, experiment.n, name).length,
	);
	const changed = changes.flatMap(({ what, name }) =>
		what === "dropped" ? [] : [name],
	);
	const dropped = changes.flatMap(({ what, name }) =>
		what === "dropped" ? [name] : [],
	);
	const untagged = conversations
		? undefined
		: noneTaggedText(records, experiment);
	const nextVersion = nextVersionOn(context, originalIn(records, experiment));
	return answerOf(
		context,
		"start",
		[
			[
				`${experimentAddress(experiment.n)} ${held ? "goes on" : "opened"}`,
				measuredFromText(folder, plan.original),
				...(conversations ? [plural(conversations, "conversation")] : []),
			].join(" · "),
			...(ended
				? [`  ${experimentAddress(ended.n)} ends, its results kept`]
				: []),
			...(conversations
				? []
				: [
						`  no case yet, recording is ${records.recordings.current() ? "on" : "off"}`,
					]),
			...(untagged ? [`  ${untagged}`] : []),
			...(questionsOf(plan.read).length
				? askedLines(plan.read)
				: ["  no question yet: replays run, nothing is judged"]),
			...(changed.length
				? [
						`  changed: ${changed.join(", ")}: asked of a version when it is tried again, on the replays kept`,
					]
				: []),
			...(dropped.length ? [`  asked no more: ${dropped.join(", ")}`] : []),
			...(conversations ? [] : latestRecordingLines(records, workOn.graph)),
			...plan.told.map((each) => `  ${each}`),
			...permissionLines(context, request, workOn.graph),
			...(conversations && !newest ? [`  ${nextVersion.how}`] : []),
			...versionCopiesSaidOnce(records),
		].join("\n"),
		[
			!conversations
				? playNext(records)
				: newest
					? gbenchLine(changed.length ? "try" : "show", newest)
					: nextVersion.line,
		],
		EXIT.done,
		{ experiment: experiment.n },
	);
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

/** `the latest recording: 5, 23 Dec 20:54, 28 conversations on 9b81f20`: what the file may name in place of playing. */
function latestRecordingLines(records: Records, graph: string): string[] {
	const latest = records.recordings
		.list()
		.find(({ before, graphs }) => !before && graphs.includes(graph));
	if (!latest) return [];
	const runs = records.runs.heads({
		graphId: graph,
		recording: latest.id,
		limit: latest.runCount,
	});
	const conversations = new Set(runs.map((run) => run.threadId || run.name));
	const commits = new Set(
		runs.map(({ commit }) => commit.slice(0, 7)).filter(Boolean),
	);
	return [
		`  the latest recording: ${latest.id}, ${localTimeText(latest.startedAt)}, ${plural(conversations.size, "conversation")}${commits.size ? ` on ${[...commits].join(", ")}` : ""}`,
	];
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

/** A new experiment: its original pinned; the one that ran ends, its results stay. */
async function begun(
	context: VerbContext<Records>,
	{ path, read }: Plan,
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
	const made = records.experiments.add(read.see, {
		file: { path, read },
		versions: [original.name],
		original: original.commit,
		rubric: rubricOfFile(read, context.clock()),
	});
	return {
		experiment: made,
		changes: [],
		...(running ? { ended: running } : {}),
	};
}
