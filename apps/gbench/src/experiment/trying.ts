// What `try` and `finish` both do to a version: the running experiment as its file says it, the version its folder's
// commit or its name stands for, its replays and those of the original, and its judges.
import { existsSync, readFileSync } from "node:fs";
import {
	EXIT,
	type ExperimentFile,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type {
	ComparisonRecord,
	ExperimentRecord,
	Records,
	VersionRecord,
} from "../records";
import {
	type Committed,
	VersionRefused,
	Versions,
	type VersionsAt,
} from "../versions";
import { readExperimentFile } from "./experiment-file";
import { judgedOf, originalIn, samplesOf } from "./experiment-state";
import { offerLabels } from "./labels";
import { referencesNow } from "./plan";
import { scriptPlacesOf, withPrograms } from "./question-programs";
import type { ReplaysDone } from "./replays-text";
import { scored } from "./scored";
import { refuseSetAside } from "./set-aside";
import { Stopped } from "./stopped";
import { parentIn } from "./verdict";
import { keepWorkFolder } from "./work-folder";
import { type Ways, withReplays } from "./working";

/** A version as a line names it: by its name, or by what a folder had committed when it was typed. */
export type VersionAsked = { name: string } | Committed;

/**
 * The version a line asks for, read when it is typed: what its folder is given since is another one, and `key` tells the
 * two apart though their lines are the same. A refusal is said by the line's own work, in its turn.
 */
export function readNow(
	records: Records,
	typed: string,
	folder: string,
): { key: string; version: () => VersionAsked } {
	try {
		const named = records.versions.get(typed);
		const version =
			named && !named.original && !Versions.isCheckout(folder)
				? { name: named.name }
				: Versions.committedIn(folder);
		return {
			key: "name" in version ? version.name : version.commit,
			version: () => version,
		};
	} catch (refusal) {
		return {
			key: "",
			version: () => {
				throw refusal;
			},
		};
	}
}

/** The version asked, made where its commit is none yet; `onTwin`: what to run where another version has its very code. */
export function versionOf(
	context: VerbContext<Records>,
	asked: VersionAsked,
	onTwin: (version: string) => string,
): VersionRecord {
	const at = Versions.at(context);
	if ("name" in asked) return Versions.named(at, asked.name);
	try {
		const version = Versions.ofCommit(at, asked);
		keepWorkFolder(context, asked.folder);
		return version;
	} catch (error) {
		if (error instanceof VersionRefused && error.twin)
			throw new VersionRefused(error.message, [onTwin(error.twin)]);
		throw error;
	}
}

/** `v2 is 3f2a1bc "the day first"; not in it, 1 file not committed: graph.ts`: what a line measures, where its folder holds more. */
export function besideIt(
	{ name, why }: VersionRecord,
	asked: VersionAsked,
): string[] {
	if ("name" in asked || !asked.uncommitted.length) return [];
	return [
		`${name} is ${asked.commit.slice(0, 7)} "${why ?? ""}"; not in it, ${Versions.uncommittedText(asked.uncommitted)}`,
	];
}

/** An answer with what is beside the commit said first in it. */
export const withBeside = (
	beside: readonly string[],
	answer: VerbAnswer,
): VerbAnswer => ({
	...answer,
	text: [...beside, answer.text].join("\n"),
});

/** The line that starts an experiment: the last one's file again, or what a file says. */
const startLineOf = (context: VerbContext<Records>): string => {
	const path = context.records.experiments
		.list()
		.find((each) => each.setup.file)?.setup.file?.path;
	return path
		? gbenchLine("start", pathFromCaller(context, path))
		: "gbench start --help";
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
export function experimentToTry(
	context: VerbContext<Records>,
): ExperimentRecord {
	const { records } = context;
	const running = records.experiments.running();
	if (!running)
		throw new Stopped("no experiment is running", [startLineOf(context)]);
	const { path, read } = running.setup.file;
	const now = existsSync(path)
		? readExperimentFile(readFileSync(path, "utf8"))
		: undefined;
	// as the records keep it: plain JSON
	const given =
		now?.file && !now.faults.length
			? (JSON.parse(
					JSON.stringify(withPrograms(now.file, scriptPlacesOf(records, path))),
				) as ExperimentFile)
			: undefined;
	if (given && Bun.deepEquals(given, read)) return running;
	if (
		!given ||
		!Bun.deepEquals(askedBy(asPinned(context, given, running)), askedBy(read))
	)
		throw new Stopped(
			`${path}, or a check or a reader it names, changed since it was started: what it asks now has to be asked of every version`,
			[gbenchLine("start", pathFromCaller(context, path))],
		);
	records.experiments.setup(running.n, {
		...running.setup,
		file: { path, read: given },
	});
	records.experiments.question(running.n, given.see);
	return records.experiments.running() as ExperimentRecord;
}

/** X-1: `original:` another name for the commit the experiment is measured from (`main`, then its sha) asks nothing anew. */
function asPinned(
	{ folder }: VerbContext<Records>,
	given: ExperimentFile,
	{ setup }: ExperimentRecord,
): ExperimentFile {
	const { original: _named, ...rest } = given;
	const { original } = setup.file.read;
	return Versions.namesCommit(folder, given.original ?? "HEAD", setup.original)
		? { ...rest, ...(original === undefined ? {} : { original }) }
		: given;
}

/** The experiment with the version in it. */
export function joined(
	records: Records,
	{ n, setup }: ExperimentRecord,
	name: string,
	only?: string,
): ExperimentRecord {
	refuseSetAside({ setup }, name);
	const isCheapLook = only !== undefined && !setup.versions.includes(name);
	records.experiments.setup(n, {
		...setup,
		...(setup.versions.includes(name) || isCheapLook
			? {}
			: { versions: [...setup.versions, name] }),
	});
	return records.experiments.get(n) as ExperimentRecord;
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
export const judgedNow = (records: Records, experiment: ExperimentRecord) =>
	judgedOf(
		records,
		experiment,
		referencesNow(experiment.setup.file.path, experiment.setup.file.read),
	);

/** A version judged against the original and the one it was built on, on the cases worked on. */
export async function versionJudged(
	context: VerbContext<Records>,
	{ wait }: Ways,
	at: VersionsAt,
	experiment: ExperimentRecord,
	name: string,
	againLine: string,
): Promise<ComparisonRecord[]> {
	const { records } = context;
	const parent = parentIn(at, experiment, name);
	const compared = await scored(
		context,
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
	{ n }: ExperimentRecord,
	version: string,
	original: string,
	{ crashed }: ReplaysDone,
): void {
	const before = new Set(
		samplesOf(records, n, original).flatMap((each) => each.failed ?? []),
	);
	// the version's own failures only: the original's just replayed are in `crashed` too, and match themselves (T54)
	const shared = crashed.find(
		({ id, why }) =>
			records.samples.get(id)?.version === version && before.has(why),
	);
	if (shared)
		throw new Stopped(
			`${version} and the original fail the same way, so it is the project's: ${shared.why}`,
			[],
			EXIT.failed,
		);
}
