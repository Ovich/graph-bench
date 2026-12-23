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
	ExperimentSetup,
	Records,
	VersionRecord,
	Wave,
} from "../records";
import { type Committed, VersionRefused, Versions } from "../versions";
import {
	type CasesTyped,
	casesPicked,
	casesPinned,
	casesThere,
	casesThereText,
} from "./cases-picked";
import { readExperimentFile } from "./experiment-file";
import {
	experimentAddress,
	judgedOf,
	originalIn,
	referenceOf,
	samplesOf,
} from "./experiment-state";
import {
	fileTaken,
	isSameExperiment,
	reopened,
	selfCheckIn,
} from "./file-taken";
import { finalStepOf, finalUseLine, finalUseOf } from "./final-step";
import { offerLabels } from "./labels";
import { firstTriedFault, referencesNow } from "./plan";
import { scriptPlacesOf, withPrograms } from "./question-programs";
import { FIRST_TRIED } from "./replays";
import type { ReplaysDone } from "./replays-text";
import { scored } from "./scored";
import { judgedOnOf, setAsideIn } from "./set-aside";
import { Stopped } from "./stopped";
import { line } from "./verdict";
import { isGrowing, wantedIn, wavesOf } from "./waves";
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

/** What a line asks of a version; what is left out, as it was asked last. */
export interface CasesAsked {
	cases?: CasesTyped;
	/** How many of a case in all. */
	replays?: number;
	/** The version it is judged against; none, the original. */
	against?: string;
}

/** One more wave, where the line asks for a case or a replay more than those before it. */
export function withWave(
	waves: readonly Wave[],
	wave: Omit<Wave, "at">,
	at: Date,
): Wave[] {
	const wanted = wantedIn(waves);
	return wave.cases.some((name) => (wanted.get(name) ?? 0) < wave.replays)
		? [...waves, { at: at.toISOString(), ...wave }]
		: [...waves];
}

/**
 * The setup with what is asked of a version from here on. A count names the first cases of the one order, the same for
 * every version; without any it runs on the cases it was last asked, else on those the experiment has used so far.
 */
function askedOfIt(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	name: string,
	{ cases, replays, against }: CasesAsked,
): ExperimentSetup {
	const { setup } = experiment;
	const before = wavesOf(setup, name);
	const had = [...wantedIn(before).keys()];
	const there =
		cases === undefined ? undefined : casesThere(context, experiment);
	const names = there
		? casesPicked(there, cases as CasesTyped)
		: had.length
			? had
			: setup.cases.tuning;
	if (!names.length) {
		const all = casesThere(context, experiment);
		throw new Stopped(
			`on how many cases? ${casesThereText(all)}: --cases <n> takes n in all, the same first ones for every version; --cases 'r4,r12' or --cases <tag>:<value> takes those; --cases all, every one`,
			[gbenchLine("try", name, "--cases", "<n>")],
		);
	}
	// picked up with nothing said, it is what it was asked
	const isAsBefore = !there && had.length > 0 && replays === undefined;
	const waves = isAsBefore
		? before
		: withWave(
				before,
				{
					cases: names,
					replays: replays ?? setup.replays,
					...(Array.isArray(cases) ? { picked: true as const } : {}),
				},
				context.clock(),
			);
	if (isGrowing(setup)) casesPinned(context, experiment, names);
	const { confirm } = setup.asked?.[name] ?? {};
	// one tried before there were waves stays as it is until a line asks more of it
	if (isAsBefore && !against && !setup.asked?.[name]) return setup;
	return {
		...setup,
		cases: {
			...setup.cases,
			...(there && isGrowing(setup) ? { order: there.order } : {}),
			tuning: [...new Set([...setup.cases.tuning, ...names])],
		},
		asked: {
			...setup.asked,
			[name]: {
				...(against ? { against } : {}),
				waves,
				...(confirm ? { confirm } : {}),
			},
		},
	};
}

/** The experiment with the version in it, and what is asked of it; as it was asked before when the line says nothing. */
export function joined(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	name: string,
	{ isLook, ...asked }: CasesAsked & { isLook?: boolean } = {
		...(experiment.setup.asked?.[name]?.against
			? { against: experiment.setup.asked[name].against }
			: {}),
	},
): ExperimentRecord {
	const { records } = context;
	const { n } = experiment;
	const setup = isLook
		? experiment.setup
		: askedOfIt(context, experiment, name, asked);
	const isIn = setup.versions.includes(name);
	const { setAside, ...rest } = setup;
	records.experiments.setup(n, {
		...rest,
		// tried again, it is set aside no more
		...(setAside
			? {
					setAside: isLook
						? setAside
						: setAside.filter((each) => each !== name),
				}
			: {}),
		...(isIn || isLook ? {} : { versions: [...setup.versions, name] }),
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
		// a line stopped on them is stopped there again, until what reads them is mended
		...(samplesOf(records, asked.experiment.n, original).length > FIRST_TRIED
			? {}
			: firstReplaysOf(context, asked.experiment)),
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

/** The very first replays of an experiment: a reader that gives nothing on them stops it there, and how far the step worked on reaches the final one is said. */
function firstReplaysOf(
	{ records, say }: VerbContext<Records>,
	experiment: ExperimentRecord,
): Pick<
	Parameters<typeof withReplays>[2],
	"faultOnFirstTried" | "onFirstOfEach"
> {
	const { path, read } = experiment.setup.file;
	const references = referencesNow(path, read);
	const faultOnFirstTried = firstTriedFault(records, {
		path,
		read,
		...(references ? { references } : {}),
	});
	return {
		...(faultOnFirstTried ? { faultOnFirstTried } : {}),
		...(finalStepOf(read)
			? {
					onFirstOfEach: () => {
						const use = finalUseOf(records, experiment);
						if (use) say?.(line("final step", finalUseLine(use)));
					},
				}
			: {}),
	};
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
			...(reference === original ? selfCheckIn(records, experiment) : []),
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
