// Recording: what runs is the switch. The bench keeps the runs of its attached servers while it runs; the capture hook
// writes an app's whether the bench runs or not, read in at its next start. No setting turns either on or off.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, type RecordingSwitch } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { Capture, thisBuildsHook } from "../capture";
import { CAPTURE_ON_LINE, gbenchLine } from "../lib/command-lines";
import { localTimeOfDayText, localTimeText } from "../lib/local-time";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { Records } from "../records";
import { Versions } from "../versions";
import {
	declaredWalkWords,
	hookErrorsLines,
	hookErrorsOf,
	poolBriefLines,
	poolGraphsOf,
	poolLines,
	type StepCasesSaid,
	stepCasesByGraph,
} from "./pool-status";
import {
	retagForChangedProgram,
	tagEntries,
	tagsFaultOf,
	takeRetaggedUnsaid,
} from "./pool-tags";

/** What a hook of a build before this one looks for before it keeps a call: always there, so it goes on recording. */
const OLDER_HOOKS_FLAG_FILE = "recording";

function switchOf(records: Records): RecordingSwitch {
	const open = records.recordings.current();
	const { now, earlier } = hookErrorsOf(records);
	return {
		on: true,
		...(open ? { id: open.id, since: open.startedAt } : {}),
		...(now ? { hookErrors: now } : {}),
		// an older hook's errors, folded: never red, never counted as now's
		...(earlier
			? {
					hookErrorsEarlier: {
						...earlier,
						before: thisBuildsHook(),
					},
				}
			: {}),
	};
}

/** What the project's hooks read, kept as the checkouts' files say now: why they cannot keep the store, when they cannot. */
function keepHookSettings(records: Records): string | undefined {
	const { captureFolder, folder } = records.project;
	try {
		// with its inherited access on Windows and 0700 elsewhere, so the hook only ever writes into it (D34c)
		mkdirSync(captureFolder, {
			recursive: true,
			...(process.platform === "win32" ? {} : { mode: 0o700 }),
		});
		const olderHooksFlag = join(captureFolder, OLDER_HOOKS_FLAG_FILE);
		if (!existsSync(olderHooksFlag)) writeFileSync(olderHooksFlag, "on\n");
		// the checkout these records are read for first, then the others still on disk
		return Versions.writeHookSettings(captureFolder, [
			folder,
			...records.checkouts
				.seen()
				.filter((each) => each !== folder && existsSync(each)),
		]);
	} catch (error) {
		// the hook keeps what it kept before
		return `${captureFolder} not writable: ${(error as Error).message}`;
	}
}

/** A capture folder a checkout had before one a project (T15b): an older hook started with it keeps nothing more there. */
function retireCaptureFolder(before: string): void {
	for (const file of [OLDER_HOOKS_FLAG_FILE, Versions.HOOK_SETTINGS_FILE])
		rmSync(join(before, file), { force: true });
}

/** What the page's sources line reads at the end of the status line. */
const NO_HOOKED_APP = " (no hooked app running)";

/**
 * `runs of <project> kept (all its checkouts), since 12:01`, its day before it on another one, and `(no hooked app
 * running)` while no hooked process writes its capture folder, never taken for a capture under way (T116a); undefined
 * while its bench does not run.
 */
function keptSinceOf(records: {
	recordings: Pick<Records["recordings"], "current">;
	project: { name: string; captureFolder: string };
}): string | undefined {
	const open = records.recordings.current();
	return (
		open &&
		`runs of ${records.project.name} kept (all its checkouts), since ${localTimeOfDayText(open.startedAt)}${Capture.hookedAppRunning(records.project.captureFolder) ? "" : NO_HOOKED_APP}`
	);
}

/** The brief's first line and the page's (T126, V4-7): since when runs are kept, and why the hook keeps no store when it
 * cannot. */
function statusLine(
	records: Records,
	idle = keepHookSettings(records),
): string {
	const walk = declaredWalkWords(records);
	return [keptSinceOf(records), idle ? `store capture idle: ${idle}` : walk]
		.filter((each) => each)
		.join(" · ");
}

/** The brief's lines: the status line, and why the cases lack tags (TAG-1). */
function briefLine(records: Records, idle?: string): string {
	const untagged = tagsFaultOf(records);
	return [
		statusLine(records, idle),
		...(untagged ? [`case tags: ${untagged.fault}`] : []),
	].join("\n");
}

const ALWAYS = "the bench always records while it runs";

/** `gbench record`: what was recorded; `on` and `off`, typed out of habit, say there is no switch. */
export const recordVerbWith =
	(stepCasesSaid: StepCasesSaid): VerbHandler<Records> =>
	async (context, request) => {
		const { records } = context;
		const [typed] = request.args;
		if (typed === "on")
			return answerOf(context, "record", ALWAYS, [], EXIT.done);
		if (typed !== undefined)
			return refused(
				context,
				"record",
				typed === "off"
					? ALWAYS
					: "record takes your app's start command, or nothing: what was recorded",
				[gbenchLine("record")],
			);
		// what the hook wrote since the last tick is read first, so the counts agree with a `show` right after
		Calls.captured.readNow(records, { folder: records.project.captureFolder });
		const storeIdle = keepHookSettings(records);
		const ofSteps = stepCasesByGraph(records, stepCasesSaid);
		const newest = records.range.newestStart({ graphs: [] });
		const day = newest && localTimeText(newest).slice(0, 10);
		const count = records.runs.countsByGraph();
		return answerOf(
			context,
			"record",
			[
				briefLine(records, storeIdle),
				...poolLines(records, ofSteps),
				day
					? `${plural(
							count.reduce((sum, each) => sum + each.count, 0),
							"run",
						)} recorded, the newest on ${day}`
					: "no run recorded yet",
			].join("\n"),
			[
				// V1-57: what makes the runs to come usable
				...([...ofSteps.values()].some(({ callsUnkept }) => callsUnkept)
					? [CAPTURE_ON_LINE]
					: []),
				...(day ? [gbenchLine("show", `@${day}`)] : []),
			],
			EXIT.done,
			{
				recording: {
					...switchOf(records),
					...(storeIdle ? { storeIdle } : {}),
				},
				pool: poolGraphsOf(records),
			},
		);
	};

export const Recording = {
	switchOf,
	keptSinceOf,
	keepHookSettings,
	retireCaptureFolder,
	tagEntries,
	retagForChangedProgram,
	takeRetaggedUnsaid,
	tagsFaultOf,
	poolGraphsOf,
	poolBriefLines,
	briefLine,
	statusLine,
	hookErrorsOf,
	declaredWalkWords,
	hookErrorsLines,
};
