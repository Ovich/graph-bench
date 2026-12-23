// What `try` and `finish` both do to a version: the running experiment as its file says it, the version its folder's
// commit or its name stands for, its replays and those of the original, and its judges.
import { existsSync, readFileSync } from "node:fs";
import {
	EXIT,
	type ExperimentFile,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type {
	ComparisonRecord,
	ExperimentRecord,
	ExperimentSetup,
	Records,
	VersionRecord,
} from "../records";
import { type Committed, VersionRefused, Versions } from "../versions";
import { readExperimentFile } from "./experiment-file";
import {
	casesAskedOf,
	experimentAddress,
	judgedOf,
	originalIn,
	referenceOf,
	samplesOf,
} from "./experiment-state";
import { fileTaken, isSameExperiment, reopened } from "./file-taken";
import { heldReplays } from "./held-replays";
import { offerLabels } from "./labels";
import { referencesNow } from "./plan";
import { scriptPlacesOf, withPrograms } from "./question-programs";
import type { ReplaysDone } from "./replays-text";
import { scored } from "./scored";
import { judgedOnOf, setAsideIn } from "./set-aside";
import { Stopped } from "./stopped";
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

/**
 * The running experiment, else the newest goes on, its file as it is now: questions changed are asked from here on, and
 * which versions were not asked them is said. A file that now asks for another experiment changes nothing of this one.
 */
export async function experimentToTry(
	context: VerbContext<Records>,
): Promise<ExperimentRecord> {
	const { records, folder, notes } = context;
	const [newest] = records.experiments.list();
	if (!newest)
		throw new Stopped("there is no experiment yet", [startLineOf(context)]);
	const running =
		records.experiments.running() ?? (await reopened(context, newest));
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
	const startLine = gbenchLine("start", pathFromCaller(context, path));
	if (!given || !isSameExperiment(folder, running.setup, given)) {
		notes?.push(
			`${given ? `${path} asks for other cases, steps or original now, which is another experiment: ${startLine}` : `${path} can't be read as it is now`}; ${experimentAddress(running.n)} goes on as it was started`,
		);
		return running;
	}
	const { experiment, changes } = fileTaken(context, running, {
		path,
		read: given,
		references: referencesNow(path, given),
	});
	const setAside = setAsideIn(experiment);
	const original = originalIn(records, experiment);
	const behind = experiment.setup.versions.filter(
		(name) =>
			name !== original &&
			!setAside.has(name) &&
			judgedOnOf(records, experiment, name) !== undefined,
	);
	if (changes.length)
		notes?.push(
			`the questions changed (${changes.map(({ name }) => name).join(", ")}): not asked yet of ${[original, ...behind].join(", ")}; ${startLine} asks them, on the replays kept`,
		);
	return experiment;
}

/** What a line asks of a version: on how many cases in all, the count last asked when not said; against which version, the original when not said. */
export interface CasesAsked {
	cases?: number;
	against?: string;
}

/** How many of the cases a version was asked to run on hold a replay of it, up to the last one that does. */
function casesInOf(
	records: Records,
	experiment: ExperimentRecord,
	name: string,
): number {
	const { setup } = experiment;
	if (!setup.versions.includes(name)) return 0;
	const held = new Set(
		heldReplays(records, experiment)
			.filter(({ version }) => version === name)
			.map(({ caseName }) => caseName),
	);
	return casesAskedOf(setup, name).findLastIndex((each) => held.has(each)) + 1;
}

/** The setup with what is asked of a version from here on; the original is asked to run on the cases of what is judged against it. */
function askedOfIt(
	records: Records,
	experiment: ExperimentRecord,
	name: string,
	{ cases, against }: CasesAsked,
): ExperimentSetup {
	const { setup } = experiment;
	const before = setup.asked?.[name];
	const isFirstCount =
		cases !== undefined &&
		!Object.values(setup.asked ?? {}).some((each) => each.cases);
	// an experiment started before counts were asked by version holds its cases in no fair order
	const inOrder = isFirstCount
		? {
				...setup,
				cases: {
					...setup.cases,
					tuning: Cases.inFairOrder(
						records,
						Cases.named(records, setup.cases.tuning),
						setup.file.read.cases.balance,
					).map((each) => each.name),
				},
			}
		: setup;
	const all = inOrder.cases.tuning.length;
	const count =
		cases === undefined
			? before?.cases
			: Math.min(
					all,
					// what is in stays in
					Math.max(
						cases,
						casesInOf(records, { ...experiment, setup: inOrder }, name),
					),
				);
	const original = originalIn(records, experiment);
	const originals = setup.asked?.[original];
	const its = {
		...(count === undefined ? {} : { cases: count }),
		...(against ? { against } : {}),
	};
	if (!setup.asked && !Object.keys(its).length) return inOrder;
	return {
		...inOrder,
		asked: {
			...setup.asked,
			[name]: its,
			...(originals?.cases && !against
				? {
						[original]: {
							cases: Math.max(originals.cases, count ?? all),
						},
					}
				: {}),
		},
	};
}

/** The experiment with the version in it, and what is asked of it; as it was asked before when the line says nothing. */
export function joined(
	records: Records,
	experiment: ExperimentRecord,
	name: string,
	{ only, ...asked }: CasesAsked & { only?: string } = {
		...(experiment.setup.asked?.[name]?.against
			? { against: experiment.setup.asked[name].against }
			: {}),
	},
): ExperimentRecord {
	const { n } = experiment;
	const setup = only
		? experiment.setup
		: askedOfIt(records, experiment, name, asked);
	const isCheapLook = only !== undefined && !setup.versions.includes(name);
	const { setAside, ...rest } = setup;
	records.experiments.setup(n, {
		...rest,
		// tried again, it is set aside no more
		...(setAside
			? { setAside: only ? setAside : setAside.filter((each) => each !== name) }
			: {}),
		...(setup.versions.includes(name) || isCheapLook
			? {}
			: { versions: [...setup.versions, name] }),
	});
	return records.experiments.get(n) as ExperimentRecord;
}

/** `v3 · the day first`. */
export const headOf = ({ name, why }: VersionRecord): string =>
	[name, why].filter(Boolean).join(" · ");

/** A version's replays, and the original's where it is judged against it, those missing sent; it stops where they say nothing of the version. */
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
		versions:
			asked.set === undefined &&
			referenceOf(records, asked.experiment, version.name) !== original
				? [version.name]
				: [original, version.name],
	});
	refuseProjectsError(records, asked.experiment, version.name, original, done);
	if (done.lost.length) {
		const lost = `${plural(done.lost.length, "replay")} failed, not by the version's doing, and count for nothing: ${done.lost[0]}`;
		// with none in there is nothing to judge
		if (
			!samplesOf(
				records,
				asked.experiment.n,
				version.name,
				asked.set === "fresh",
			).length
		)
			throw new Stopped(
				`${headOf(version)}\n  ${lost}`,
				[asked.againLine],
				EXIT.stillRunning,
			);
		context.notes?.push(`${lost}; ${asked.againLine} sends them again`);
	}
	return done;
}

/** The questions and references an experiment judges by, as its file holds them now. */
export const judgedNow = (records: Records, experiment: ExperimentRecord) =>
	judgedOf(
		records,
		experiment,
		referencesNow(experiment.setup.file.path, experiment.setup.file.read),
	);

/** A version judged against its reference on the cases both run on; the original, where it is that, against itself too. */
export async function versionJudged(
	context: VerbContext<Records>,
	{ wait }: Ways,
	experiment: ExperimentRecord,
	name: string,
	againLine: string,
): Promise<ComparisonRecord[]> {
	const { records } = context;
	const original = originalIn(records, experiment);
	const reference = referenceOf(records, experiment, name);
	const compared = await scored(
		context,
		judgedNow(records, experiment),
		[
			...(reference === original ? [{ a: original, b: original }] : []),
			{ a: reference, b: name },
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
