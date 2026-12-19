// What `try` and `finish` both do to a version: the running experiment as its file says it, the version its worktree or its
// name stands for, its replays and those of the original, and its judges.
import { existsSync, readFileSync } from "node:fs";
import { EXIT, type ExperimentFile } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonRecord, Records, VersionRecord } from "../records";
import { Versions, type VersionsAt } from "../versions";
import { readExperimentFile } from "./experiment-file";
import {
	type FiledExperiment,
	judgedOf,
	originalIn,
	runningExperiment,
	samplesOf,
} from "./experiment-state";
import { offerLabels } from "./labels";
import { referencesNow } from "./plan";
import { type ReplaysDone, Stopped } from "./replays";
import { scored } from "./scored";
import { parentIn } from "./verdict";
import { type Ways, withReplays } from "./working";

/** A version as a line names it: what was typed, and the folder that is. */
export interface VersionTyped {
	typed: string;
	worktree: string;
}

/** A version there is, by its name, unless a checkout has that name; else the worktree's commit as one. */
export async function versionAsked(
	records: Records,
	at: VersionsAt,
	{ typed, worktree }: VersionTyped,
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

/** What a file asks: all of it but the words that are for reading, and who stands behind each line. */
const askedBy = ({
	see: _see,
	goodEnough: _until,
	howItGetsThere: _how,
	by: _by,
	...asked
}: ExperimentFile) => asked;

/**
 * The running experiment, its file as it was last started. An edit that asks nothing anew is taken as it is; any other is
 * started first.
 */
export function experimentToTry(records: Records): FiledExperiment {
	const running = runningExperiment(records);
	if (!running)
		throw new Stopped("no experiment is running", [startLineOf(records)]);
	const { path, read } = running.setup.file;
	const now = existsSync(path)
		? readExperimentFile(readFileSync(path, "utf8"))
		: undefined;
	// as the records keep it: plain JSON
	const given =
		now?.file && !now.faults.length
			? (JSON.parse(JSON.stringify(now.file)) as ExperimentFile)
			: undefined;
	if (given && Bun.deepEquals(given, read)) return running;
	if (!given || !Bun.deepEquals(askedBy(given), askedBy(read)))
		throw new Stopped(
			`${path} changed since it was started: what it asks now has to be asked of every version`,
			[gbenchLine("start", path)],
		);
	records.experiments.setup(running.n, {
		...running.setup,
		file: { path, read: given },
	});
	records.experiments.question(running.n, given.see);
	return runningExperiment(records) as FiledExperiment;
}

/** Its questions, its cases and its numbers, with the version in it. */
export function joined(
	records: Records,
	{ n, setup }: FiledExperiment,
	name: string,
	only?: string,
	replays?: number,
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

/** `v3 · the day first`. */
export const headOf = ({ name, why }: VersionRecord): string =>
	[name, why].filter(Boolean).join(" · ");

/** A version's replays and the original's, those missing sent; it stops where they say nothing of the version. */
export async function versionReplayed(
	context: VerbContext<Records>,
	ways: Ways,
	version: VersionRecord,
	asked: Omit<Parameters<typeof withReplays>[2], "versions">,
): Promise<ReplaysDone> {
	const { records } = context;
	const original = originalIn(records, asked.experiment);
	const done = await withReplays(context, ways, {
		...asked,
		versions: [original, version.name],
	});
	refuseProjectsError(records, asked.experiment, version.name, original, done);
	if (done.lost.length)
		throw new Stopped(
			`${headOf(version)}\n  ${plural(done.lost.length, "replay")} failed, not by the version's doing, and count for nothing: ${done.lost[0]}`,
			[asked.againLine],
			EXIT.stillRunning,
		);
	return done;
}

/** The questions and references an experiment judges by, as its file holds them now. */
export const judgedNow = (records: Records, experiment: FiledExperiment) =>
	judgedOf(
		records,
		experiment,
		referencesNow(experiment.setup.file.path, experiment.setup.file.read),
	);

/** A version judged against the original and the one it was built on, on the cases worked on. */
export async function versionJudged(
	records: Records,
	{ wait }: Ways,
	at: VersionsAt,
	experiment: FiledExperiment,
	name: string,
	againLine: string,
): Promise<ComparisonRecord[]> {
	const parent = parentIn(at, experiment, name);
	const compared = await scored(
		records,
		judgedNow(records, experiment),
		[
			{ a: originalIn(records, experiment), b: name },
			...(parent ? [{ a: parent, b: name }] : []),
		],
		againLine,
		wait,
	);
	offerLabels(records, experiment);
	return compared;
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
