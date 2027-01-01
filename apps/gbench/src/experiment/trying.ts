// What `try` and `finish` both do to a version: the running experiment as its file says it, the version its folder's
// commit or its name stands for, its replays and those of the original, and its judges.
import { existsSync, readFileSync } from "node:fs";
import {
	type ExperimentFile,
	REPLAYS,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import { Recording } from "../recording";
import type {
	ComparisonRecord,
	ExperimentRecord,
	ExperimentSetup,
	Records,
	VersionRecord,
	Wave,
} from "../records";
import {
	type Committed,
	VersionNotReady,
	VersionRefused,
	Versions,
} from "../versions";
import { casesChecked } from "./cases-checked";
import { readExperimentFile } from "./experiment-file";
import {
	fileTaken,
	isSameExperiment,
	reopened,
	selfCheckIn,
} from "./file-taken";
import { Halts } from "./halts";
import { offerLabels } from "./labels";
import { planOf, referencesNow } from "./plan";
import { scriptPlacesOf, withPrograms } from "./question-programs";
import {
	type CasesTyped,
	casesPicked,
	casesThere,
	LIST_LINE,
	listText,
	noRunText,
} from "./reading/cases-listed";
import {
	experimentAddress,
	judgedOf,
	judgedOnOf,
	originalIn,
	referenceOf,
	samplesOf,
} from "./reading/experiment-state";
import { finalStepOf, finalUseLine, finalUseOf } from "./reading/final-step";
import { OverCap, Stopped, VersionStopped } from "./reading/stopped";
import { casesDrawn, wantedIn, wavesOf } from "./reading/waves";
import type { ReplaysDone } from "./replays-text";
import { scored } from "./scored";
import { storeLines } from "./store-plan";
import { line } from "./verdict";
import { LineLeft } from "./work";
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
			named && !Versions.isCheckout(folder)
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

/**
 * The version asked, made where its commit is none yet; `onTwin`: what to run where another version of the experiment has
 * its very code. One of another experiment is that version, as its own commit is.
 */
export function versionOf(
	context: VerbContext<Records>,
	asked: VersionAsked,
	/** The experiment's versions. */
	versions: readonly string[],
	onTwin: (version: string) => string,
): VersionRecord {
	const at = Versions.at(context);
	if ("name" in asked) return Versions.named(at, asked.name);
	try {
		const version = Versions.ofCommit(at, asked);
		keepWorkFolder(context, asked.folder);
		return version;
	} catch (error) {
		if (!(error instanceof VersionRefused && error.twin)) throw error;
		if (versions.includes(error.twin))
			throw new VersionRefused(error.message, [onTwin(error.twin)]);
		keepWorkFolder(context, asked.folder);
		return Versions.named(at, error.twin);
	}
}

/** `v2 is 3f2a1bc "the day first"; not in it, 1 file not committed: graph.ts`: what a line measures, where its folder holds more. */
export function besideIt(
	{ name, why, commit }: VersionRecord,
	asked: VersionAsked,
): string[] {
	if ("name" in asked || !asked.uncommitted.length) return [];
	return [
		`${name} is ${commit.slice(0, 7)} "${why ?? ""}"; not in it, ${Versions.uncommittedText(asked.uncommitted)}`,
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

/** T131: the cases a changed case-tags script tags otherwise, before any is drawn by its tags; said once. */
function retagged({ records, notes }: VerbContext<Records>): void {
	Recording.retagForChangedProgram(records);
	const count = Recording.takeRetaggedUnsaid(records);
	if (count)
		notes?.push(`re-tagged ${plural(count, "case")} (case-tags changed)`);
}

/**
 * The running experiment, else the newest goes on, its file as it is now: questions changed are asked from here on, and
 * which versions are not asked them is said, `asked` of this line aside. A file that now asks for
 * another experiment changes nothing of this one.
 */
export async function experimentToTry(
	context: VerbContext<Records>,
	asked: VersionAsked,
): Promise<ExperimentRecord> {
	const { records, folder, notes } = context;
	const newest = records.experiments.current();
	if (!newest)
		throw new Stopped("there is no experiment yet", [startLineOf(context)]);
	const running =
		records.experiments.running() ?? (await reopened(context, newest));
	retagged(context);
	const { path, read } = running.setup.file;
	if (!existsSync(path)) {
		notes?.push(
			`${path} is gone; ${experimentAddress(running.n)} goes on as it was last read`,
		);
		return running;
	}
	const { file, faults, unfilled } = readExperimentFile(
		readFileSync(path, "utf8"),
	);
	const isAsked = running.setup.rubric.criteria.length > 0;
	const given =
		file && !faults.length && !(isAsked && unfilled.length)
			? (JSON.parse(
					JSON.stringify(withPrograms(file, scriptPlacesOf(records, path))),
				) as ExperimentFile)
			: undefined;
	if (
		given &&
		Bun.deepEquals(given, read) &&
		// their order counts too: it is the one a count takes them in
		JSON.stringify(given.cases) === JSON.stringify(read.cases)
	)
		return running;
	const planned = await planOf(records, folder, path, running.setup);
	// nothing is sent on questions that are being changed (runs-cases-waves#D3)
	if ("refused" in planned) throw new Stopped(planned.refused, planned.next);
	const { plan } = planned;
	if (!isSameExperiment(folder, running.setup, plan.read)) {
		notes?.push(
			`${path} asks for another step or original now, which is another experiment: ${gbenchLine("start", pathFromCaller(context, path))}; ${experimentAddress(running.n)} goes on as it was opened`,
		);
		return running;
	}
	const { experiment, changes } = fileTaken(context, running, plan);
	const original = originalIn(records, experiment);
	const isAskedNow = (name: string) =>
		"name" in asked
			? name === asked.name
			: records.versions.get(name)?.commit === asked.commit;
	const behind = experiment.setup.versions.filter(
		(name) =>
			name !== original &&
			!isAskedNow(name) &&
			judgedOnOf(records, experiment, name) !== undefined,
	);
	if (changes.length)
		notes?.push(
			`the rubric changed (${changes.map(({ name }) => name).join(", ")}): each version is asked it when it is tried again, on the replays kept${behind.length ? `; until then ${behind.join(", ")} keep${behind.length === 1 ? "s" : ""} what ${behind.length === 1 ? "it" : "they"} came to, by the earlier rubric` : ""}`,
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
	const { records } = context;
	const { setup } = experiment;
	// as asked, the cases taken out of the list since too: they count again when their line comes back
	const before = setup.asked?.[name]?.waves ?? [];
	const had = [...wantedIn(wavesOf(setup, name)).keys()];
	const there =
		cases === undefined ? undefined : casesThere(records, experiment, name);
	const names = there
		? casesPicked(there, cases as CasesTyped)
		: had.length
			? had
			: casesDrawn(setup);
	if (!names.length) {
		const all = there ?? casesThere(records, experiment, name);
		if (!all.order.length)
			throw new Stopped(
				[
					all.left.length
						? `no case of ${all.of} has its run yet: ${all.left.join(", ")}`
						: `no case of ${all.of} yet: name some under cases: in ${setup.file.path}`,
					...storeLines(setup.file.read, records),
				].join("\n"),
				[LIST_LINE],
			);
		throw new Stopped(
			`on how many cases? ${listText(all)}: --cases <n> takes n in all, the same first ones for every version; --cases '<name>,<name>' takes those; --cases all, every one with a run`,
			[gbenchLine("try", name, "--cases", "<n>")],
		);
	}
	const left = there && noRunText(there);
	if (there && left && (cases === "all" || Number(cases) > names.length))
		context.notes?.push(
			`${listText(there)}; ${left}: the same line takes them once they have it`,
		);
	// picked up with nothing said, it is what it was asked
	const isAsBefore = !there && had.length > 0 && replays === undefined;
	const waves = isAsBefore
		? before
		: withWave(
				before,
				{
					cases: names,
					replays: replays ?? REPLAYS,
					...(Array.isArray(cases) ? { picked: true as const } : {}),
				},
				context.clock(),
			);
	casesChecked(context, experiment, names);
	const { confirm } = setup.asked?.[name] ?? {};
	return {
		...setup,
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

/** One stopped, taken up again as it was asked. */
function takenUp(experiment: ExperimentRecord, name: string): ExperimentRecord {
	const { stopped = {}, ...setup } = experiment.setup;
	const { [name]: its, ...others } = stopped;
	return its
		? {
				...experiment,
				setup: {
					...setup,
					asked: { ...setup.asked, [name]: its },
					...(Object.keys(others).length ? { stopped: others } : {}),
				},
			}
		: experiment;
}

/** The experiment with the version in it, and what is asked of it; as it was asked before when the line says nothing. */
export function joined(
	context: VerbContext<Records>,
	running: ExperimentRecord,
	name: string,
	{ isLook, ...asked }: CasesAsked & { isLook?: boolean } = {
		...(running.setup.asked?.[name]?.against
			? { against: running.setup.asked[name].against }
			: {}),
	},
): ExperimentRecord {
	const { records } = context;
	const { n } = running;
	const experiment = isLook ? running : takenUp(running, name);
	const setup = isLook
		? experiment.setup
		: askedOfIt(context, experiment, name, asked);
	const isIn = setup.versions.includes(name);
	records.experiments.setup(n, {
		...setup,
		...(isIn || isLook ? {} : { versions: [...setup.versions, name] }),
	});
	return records.experiments.get(n) as ExperimentRecord;
}

/**
 * What puts the experiment back as it was before a line, when that line failed with nothing of it held: refused before any
 * replay (over the budget, its step lost), it leaves neither what it asked nor a version it brought in. A line left keeps
 * both, for whoever picks it up; so does one that stopped its version, whose row says why.
 */
export function undoneIfNoneHeld(
	records: Records,
	{ n, setup: before }: Pick<ExperimentRecord, "n" | "setup">,
	version: string,
): (error: unknown) => never {
	const heldBefore = records.experiments.heldEver(n).length;
	return (error) => {
		const isKept =
			error instanceof LineLeft ||
			error instanceof VersionStopped ||
			error instanceof VersionNotReady;
		if (!isKept && records.experiments.heldEver(n).length <= heldBefore) {
			const { asked: _, ...now } = (
				records.experiments.get(n) as ExperimentRecord
			).setup;
			records.experiments.setup(n, {
				...now,
				versions: now.versions.filter(
					(name) => name !== version || before.versions.includes(name),
				),
				...(before.asked ? { asked: before.asked } : {}),
				...(before.stopped ? { stopped: before.stopped } : {}),
			});
		}
		throw error;
	};
}

/** `v3 · the day first`. */
export const headOf = ({ name, why }: VersionRecord): string =>
	[name, why].filter(Boolean).join(" · ");

/** A version's replays, and the original's where it is judged against it, those missing sent; it stops where they say nothing of the version. */
export async function versionReplayed(
	context: VerbContext<Records>,
	ways: Ways,
	version: VersionRecord,
	{
		isConfirming = false,
		isLook = false,
		...asked
	}: Omit<Parameters<typeof withReplays>[2], "versions"> & {
		/** A look at one case (V9-1): what comes of it is the look's, not the version's. */
		isLook?: boolean;
		/** On the cases that confirm it, where the original runs whatever it is judged against. */
		isConfirming?: boolean;
	},
): Promise<ReplaysDone> {
	const { records } = context;
	const { n } = asked.experiment;
	const original = originalIn(records, asked.experiment);
	const versions =
		!isConfirming &&
		(version.name === original ||
			referenceOf(records, asked.experiment, version.name) !== original)
			? [version.name]
			: [original, version.name];
	const stoppedAt = ({
		version: name,
		stop,
	}: Pick<VersionStopped, "version" | "stop">) => {
		// the original's stop on a version's line is that version's too: nothing of it is sent
		if (!isLook)
			for (const each of new Set([name, version.name])) {
				const { fixFirst, ...its } = stop;
				// what puts one right is no word of the other's
				Halts.versionStopped(
					records,
					n,
					each,
					each === name && fixFirst
						? { ...its, fixFirst, line: asked.againLine }
						: its,
					context.clock(),
				);
			}
	};
	const done = await withReplays(context, ways, {
		...(samplesOf(records, asked.experiment.n, original).length
			? {}
			: finalUseSaid(context, asked.experiment)),
		...asked,
		versions,
	}).catch((error: unknown) => {
		if (error instanceof VersionStopped) stoppedAt(error);
		// refused before anything was sent, only a version it had stopped already takes the new figure
		if (
			error instanceof OverCap &&
			!isLook &&
			(error.isUnderway ||
				Halts.stopOf(records, n, version.name)?.kind === "over the cap")
		)
			Halts.versionStopped(
				records,
				n,
				version.name,
				{
					kind: "over the cap",
					words: "over the project's budget",
					needs: error.needs,
				},
				context.clock(),
			);
		if (error instanceof VersionNotReady)
			stoppedAt({
				version: error.version,
				stop: {
					kind: "not started",
					words: ["server didn't start", error.errorName]
						.filter(Boolean)
						.join(": "),
					fixFirst: error.fixFirst,
				},
			});
		throw error;
	});
	const [first] = done.lost;
	if (first) {
		const lost = `${plural(done.lost.length, "replay")} never came back, not counted: ${first.why}`;
		const putRight = done.lost.find((each) => each.putRight)?.putRight;
		// with none in there is nothing to judge
		if (!samplesOf(records, n, version.name).length) {
			const stopped = new VersionStopped(
				version.name,
				{
					kind: "gone",
					words: `${plural(done.lost.length, "replay")} never came back`,
				},
				`${headOf(version)}\n  ${lost}`,
				[...(putRight ? [putRight] : []), asked.againLine],
			);
			stoppedAt(stopped);
			throw stopped;
		}
		context.notes?.push(
			`${lost}; ${putRight ? `${putRight}; then ` : ""}${asked.againLine} sends ${done.lost.length === 1 ? "it" : "them"} again`,
		);
	}
	if (!isLook) Halts.versionsWentThrough(records, n, versions);
	return done;
}

/** On an experiment's very first replays: how far the step worked on reaches the final one, said once each case has one. */
const finalUseSaid = (
	{ records, say }: VerbContext<Records>,
	experiment: ExperimentRecord,
): Pick<Parameters<typeof withReplays>[2], "onFirstOfEach"> =>
	finalStepOf(experiment.setup.file.read)
		? {
				onFirstOfEach: () => {
					const use = finalUseOf(records, experiment);
					if (use) say?.(line("final step", finalUseLine(use)));
				},
			}
		: {};

/** The questions and references an experiment judges by, as its file holds them now. */
export const judgedNow = (records: Records, experiment: ExperimentRecord) =>
	judgedOf(
		records,
		experiment,
		referencesNow(experiment.setup.file.path, experiment.setup.file.read),
	);

/** A version judged against its reference on the cases both run on; the original, where it is that or run alone, against itself. */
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
			...(name === original ? [] : [{ a: reference, b: name }]),
		],
		againLine,
		wait,
	);
	offerLabels(records, experiment);
	return compared;
}
