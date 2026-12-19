// `gbench try <worktree> [--only <case>] [--until replays] [--replays <n>]`: the worktree's commit as the next version,
// replayed on the cases worked on, judged against the original and the version it was built on, its verdict given. The same
// line again goes on from wherever it was.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records, VersionRecord } from "../records";
import { Versions, type VersionsAt } from "../versions";
import { readExperimentFile } from "./experiment-file";
import {
	type FiledExperiment,
	judgedOf,
	runningExperiment,
	samplesOf,
} from "./experiment-state";
import { offerLabels } from "./labels";
import { referencesNow } from "./plan";
import { type ReplaysDone, replaysText, Stopped } from "./replays";
import { caseLines } from "./show-case";
import { crashedText, worktreeOf } from "./start-verb";
import {
	nextOfVerdict,
	originalIn,
	parentIn,
	type VersionVerdict,
	verdictLines,
	verdictOf,
} from "./verdict";
import { type Ways, withJudges, withReplays, working } from "./working";

const REPLAYS_MOST = 20;

export const tryVerbOf =
	(ways: Ways = {}) =>
	async (
		context: VerbContext<Records>,
		request: VerbRequest,
	): Promise<VerbAnswer> => {
		const [path] = request.args;
		const typed = request.typed ?? path;
		const { flags } = request;
		if (!typed)
			return refused(context, "try", "try takes a version's worktree", [
				worktreeOf(context).line,
			]);
		const only = typeof flags.only === "string" ? flags.only : undefined;
		const replays =
			flags.replays === undefined ? undefined : Number(flags.replays);
		if (
			replays !== undefined &&
			!(Number.isInteger(replays) && replays > 0 && replays <= REPLAYS_MOST)
		)
			return refused(
				context,
				"try",
				`--replays: 1 to ${REPLAYS_MOST} a case, in all`,
				[gbenchLine("try", typed)],
			);
		if (flags.until !== undefined && flags.until !== "replays")
			return refused(context, "try", "--until takes replays", [
				gbenchLine("try", typed, "--until", "replays"),
			]);
		const line = gbenchLine(
			"try",
			typed,
			...(only ? ["--only", only] : []),
			...(flags.until ? ["--until", "replays"] : []),
			...(replays ? ["--replays", String(replays)] : []),
		);
		return working(context, "try", line, () =>
			tried(context, ways, {
				typed,
				worktree: resolve(context.folder, path ?? typed),
				line,
				isReplaysOnly: flags.until !== undefined,
				...(only ? { only } : {}),
				...(replays ? { replays } : {}),
			}),
		);
	};

interface TryAsked {
	typed: string;
	worktree: string;
	line: string;
	only?: string;
	isReplaysOnly: boolean;
	replays?: number;
}

async function tried(
	context: VerbContext<Records>,
	ways: Ways,
	asked: TryAsked,
): Promise<VerbAnswer> {
	const { records } = context;
	const at = Versions.at(context);
	const running = experimentToTry(records);
	const { only, line } = asked;
	const { tuning } = running.setup.cases;
	if (only && !tuning.includes(only))
		throw new Stopped(
			`--only ${only}: no case to work on; they are ${tuning.join(", ")}`,
			[gbenchLine("try", asked.typed, "--only", tuning[0] ?? "")],
		);
	const version = await versionAsked(records, at, asked);
	const { name } = version;
	const experiment = joined(records, running, name, only, asked.replays);
	const original = originalIn(records, experiment);
	context.say?.(`${name} · ${version.why ?? ""}`);
	const done = await withReplays(context, ways, {
		experiment,
		versions: [original, name],
		againLine: line,
		...(only ? { only, replays: asked.replays ?? 1 } : {}),
	});
	refuseProjectsError(records, experiment, name, original, done);
	const head = `${name}${version.why ? ` · ${version.why}` : ""}`;
	if (done.lost.length)
		throw new Stopped(
			`${head}\n  ${plural(done.lost.length, "replay")} failed, not by the version's doing, and count for nothing: ${done.lost[0]}`,
			[line],
			EXIT.stillRunning,
		);
	const spent = `  ${replaysText(done)}${crashedText(done.crashed)}`;
	if (only)
		return answerOf(
			context,
			"try",
			[head, spent, ...caseLines(records, experiment, name, only)].join("\n"),
			[gbenchLine("try", asked.typed)],
			EXIT.done,
			{ version: name },
		);
	if (asked.isReplaysOnly)
		return answerOf(
			context,
			"try",
			[
				head,
				spent,
				`  no judge was asked: read them with gbench show ${name}/<case>; the cases: ${tuning.join(", ")}`,
			].join("\n"),
			[gbenchLine("try", asked.typed)],
			EXIT.done,
			{ version: name },
		);
	const parent = parentIn(at, experiment, name);
	context.say?.(`${spent.trim()}; its judge files are next`);
	await withJudges(
		records,
		ways,
		judgedOf(
			records,
			experiment,
			referencesNow(experiment.setup.file.path, experiment.setup.file.read),
		),
		[{ a: original, b: name }, ...(parent ? [{ a: parent, b: name }] : [])],
		line,
	);
	offerLabels(records, experiment);
	const verdict = verdictOf(records, at, experiment, name) as VersionVerdict;
	return answerOf(
		context,
		"try",
		verdictLines(records, verdict).join("\n"),
		[nextOfVerdict(verdict, (from) => worktreeOf(context, from).line)],
		EXIT.done,
		{ verdict },
	);
}

/** A version there is, by its name, unless a checkout has that name; else the worktree's commit as one. */
async function versionAsked(
	records: Records,
	at: VersionsAt,
	{ typed, worktree }: TryAsked,
): Promise<VersionRecord> {
	const named = records.versions.get(typed);
	return named && !named.original && !Versions.isCheckout(worktree)
		? named
		: Versions.ofWorktree(at, worktree);
}

/** The line that starts an experiment: the last one's file again, or what a file says. */
const startLineOf = (records: Records): string => {
	const path = records.experiments.list().find((each) => each.setup.file)?.setup
		.file?.path;
	return path ? gbenchLine("start", path) : "gbench start --help";
};

/** The running experiment, its file as it was last started: an edited one is started first. */
function experimentToTry(records: Records): FiledExperiment {
	const running = runningExperiment(records);
	if (!running)
		throw new Stopped("no experiment is running", [startLineOf(records)]);
	const { path, read } = running.setup.file;
	const now =
		existsSync(path) && readExperimentFile(readFileSync(path, "utf8"));
	// as the records keep it: plain JSON
	const isSame =
		now &&
		!now.faults.length &&
		Bun.deepEquals(JSON.parse(JSON.stringify(now.file)), read);
	if (!isSame)
		throw new Stopped(
			`${path} changed since it was started: what it asks now has to be asked of every version`,
			[gbenchLine("start", path)],
		);
	return running;
}

/** Its questions, its cases and its numbers, with the version in it. */
function joined(
	records: Records,
	{ n, setup }: FiledExperiment,
	name: string,
	only: string | undefined,
	replays: number | undefined,
): FiledExperiment {
	const isCheapLook = only !== undefined && !setup.versions.includes(name);
	records.experiments.setup(n, {
		...setup,
		...(setup.versions.includes(name) || isCheapLook
			? {}
			: { versions: [...setup.versions, name] }),
		...(replays && !only && replays > setup.replays ? { replays } : {}),
	});
	return records.experiments.get(n) as FiledExperiment;
}

/** The same error on the original: the project's, nothing a version can win or lose on. */
function refuseProjectsError(
	records: Records,
	{ n }: FiledExperiment,
	version: string,
	original: string,
	{ crashed }: ReplaysDone,
): void {
	const before = new Set(
		samplesOf(records, n, original).flatMap((each) => each.failed ?? []),
	);
	const shared = crashed.find(({ why }) => before.has(why));
	if (shared)
		throw new Stopped(
			`${version} and the original fail the same way, so it is the project's: ${shared.why}`,
			[],
			EXIT.failed,
		);
}
