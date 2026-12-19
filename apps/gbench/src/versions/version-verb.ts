// `gbench version add|pin|list|stop|rm` (node-replay §3): the versions an experiment compares, each served by its own Agent Server.
import { resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { processIsAlive } from "../lib/process-alive";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { Records, VersionFileChange, VersionRecord } from "../records";
import {
	INSTALL_LIMIT_S,
	ORIGINAL_NAME,
	READY_LIMIT_DEFAULT_S,
} from "./consts";
import {
	addVersion,
	pinOriginal,
	removeVersion,
	serve,
	stop,
	type VersionStep,
	versionStepsOf,
	versionsAt,
} from "./version-lifecycle";
import { VersionRefused } from "./version-refused";
import { isWorktreeGone, type Served } from "./version-server";

type VersionContext = VerbContext<Records>;
type Subverb = (
	context: VersionContext,
	request: VerbRequest,
) => Promise<VerbAnswer>;

const SUBVERBS: Record<string, Subverb> = {
	add: addAnswer,
	pin: pinAnswer,
	list: async (context) => listAnswer(context),
	stop: stopAnswer,
	rm: rmAnswer,
};

export async function versionVerb(
	context: VersionContext,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const subverb = SUBVERBS[request.args[0] ?? "list"];
	if (!subverb)
		return refused(
			context,
			"version",
			`version takes ${Object.keys(SUBVERBS).join(", ")}`,
			["gbench version --help"],
		);
	try {
		return await subverb(context, request);
	} catch (error) {
		if (!(error instanceof VersionRefused)) throw error;
		return refused(context, "version", error.message, error.next);
	}
}

/** How long the CLI holds a version verb: an install, then the ready wait (`--for`), with room. */
export function versionHoldSeconds(flags: VerbRequest["flags"]): number {
	return INSTALL_LIMIT_S + readyLimitOf(flags) + 30;
}

function readyLimitOf(flags: VerbRequest["flags"]): number {
	const asked = Number(flags.for);
	return Number.isFinite(asked) && asked > 0 ? asked : READY_LIMIT_DEFAULT_S;
}

async function addAnswer(
	context: VersionContext,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const name = request.args[1];
	const worktree = request.flags.worktree;
	if (!name || typeof worktree !== "string")
		return refused(
			context,
			"version",
			"version add takes a name and --worktree",
			["gbench version add v2 --worktree ../wt/x --why '<what it changes>'"],
		);
	const why =
		typeof request.flags.why === "string" ? request.flags.why : undefined;
	const at = versionsAt(context);
	const before = context.records.versions.get(name);
	const version = await addVersion(at, name, {
		worktree: resolve(request.folder, worktree),
		...(why === undefined ? {} : { why }),
	});
	const served = await serve(at, name, {
		readyLimitS: readyLimitOf(request.flags),
	});
	const original = context.records.versions.get(ORIGINAL_NAME);
	const steps = versionStepsOf(at);
	const isRepointed = before !== undefined && before.commit !== version.commit;
	return answerOf(
		context,
		"version",
		[
			`${versionHead(version)} · ${servedWords(served)}`,
			...stepLine(steps.get(name)),
			...(original ? [originalLine(original)] : []),
			...(isRepointed ? [repointedLine(version, before.commit)] : []),
		].join("\n"),
		isRepointed
			? [freshRoundLine(context.records, name), "gbench version list"]
			: [gbenchLine("version", "stop", name), "gbench version list"],
		EXIT.done,
		{ version, served, step: steps.get(name) },
	);
}

async function pinAnswer(
	context: VersionContext,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const ref = request.args[1];
	if (!ref)
		return refused(
			context,
			"version",
			"version pin takes a git ref or commit",
			["gbench version pin HEAD"],
		);
	const at = versionsAt(context);
	const original = await pinOriginal(at, ref);
	const served = await serve(at, ORIGINAL_NAME, {
		readyLimitS: readyLimitOf(request.flags),
	});
	return answerOf(
		context,
		"version",
		`${originalHead(original)} · ${servedWords(served)}`,
		nextAfterPin(context.records),
		EXIT.done,
		{ version: original, served },
	);
}

function listAnswer(context: VersionContext): VerbAnswer {
	const versions = context.records.versions.list();
	if (versions.length === 0)
		return answerOf(
			context,
			"version",
			"no versions: pin the original first",
			["gbench version pin <ref>"],
			EXIT.done,
			{ versions },
		);
	const steps = versionStepsOf(versionsAt(context));
	return answerOf(
		context,
		"version",
		versions
			.flatMap((each) => listedLines(each, steps.get(each.name)))
			.join("\n"),
		[
			...versions
				.filter(isWorktreeGone)
				.map((each) => gbenchLine("version", "rm", each.name)),
			...(versions.some((each) => each.pid !== undefined)
				? ["gbench version stop --all"]
				: []),
		],
		EXIT.done,
		{
			versions: versions.map((each) => ({
				...each,
				...(isWorktreeGone(each) ? { missing: true } : {}),
				...(steps.has(each.name) ? { step: steps.get(each.name) } : {}),
			})),
		},
	);
}

async function stopAnswer(
	context: VersionContext,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const name = request.args[1];
	const target = request.flags.all === true ? "all" : name;
	if (!target || (target === "all" && name !== undefined))
		return refused(context, "version", "version stop takes a name or --all", [
			"gbench version stop v2",
			"gbench version stop --all",
		]);
	const stopped = await stop(versionsAt(context), target);
	return answerOf(
		context,
		"version",
		stopped.length
			? stopped
					.map(
						(each) =>
							`${each.name}${each.superseded ? "'s superseded server" : ""} stopped${each.port ? ` · :${each.port} free` : ""}`,
					)
					.join("\n")
			: "no version was serving",
		["gbench version list"],
		EXIT.done,
		{ stopped: stopped.map((each) => each.name) },
	);
}

/** `version rm <name>` (node-replay FIX5): a version dropped, a missing one above all; its server stopped first. */
async function rmAnswer(
	context: VersionContext,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const name = request.args[1];
	if (!name)
		return refused(context, "version", "version rm takes a name", [
			"gbench version list",
		]);
	const removed = await removeVersion(versionsAt(context), name);
	return answerOf(
		context,
		"version",
		`${name} removed${removed.madeWorktree ? " · its worktree too, gbench made it" : ` · its worktree ${removed.worktree} left as it is`}`,
		["gbench version list"],
		EXIT.done,
		{ removed: name },
	);
}

/** A name re-pointed at another commit (FIX8): its earlier samples stay, and are never compared with the new code's. */
const repointedLine = (version: VersionRecord, oldCommit: string): string =>
	`${version.name} now points at ${shortCommit(version)}: its samples of ${oldCommit.slice(0, 7)} stay in the records and are not compared; replay a round on the new code`;

/** A fresh round of the open experiment on the version, or how to make one. */
function freshRoundLine(records: Records, name: string): string {
	const tag = records.experiments.open()?.setup.cases?.tuning;
	return tag
		? gbenchLine(
				"resend",
				"--tag",
				tag,
				"--versions",
				`${ORIGINAL_NAME},${name}`,
				"--n",
				"3",
				"--dry",
			)
		: "gbench resend --help";
}

/** After a pin (NEW-3b): a version to compare added only when none is there yet; else the versions as they stand. */
export function nextAfterPin(records: Records): string[] {
	return records.versions.list().some((each) => !each.original)
		? ["gbench version list"]
		: ["gbench version add <name> --worktree <path> --why '<what it changes>'"];
}

const shortCommit = (version: VersionRecord) => version.commit.slice(0, 7);

/** `v2 · 7d02b11 · 3 files +38 −13` */
const versionHead = (version: VersionRecord): string =>
	`${version.name} · ${shortCommit(version)} · ${sizeWords(version.changes)}`;

function sizeWords(changes: VersionFileChange[]): string {
	const added = changes.reduce((sum, each) => sum + each.added, 0);
	const removed = changes.reduce((sum, each) => sum + each.removed, 0);
	return `${plural(changes.length, "file")} +${added} −${removed}`;
}

/** `vs v2, its parent: 1 file +3 −1 (src/graph.ts)`, or that it is the same code. */
function stepLine(step: VersionStep | undefined): string[] {
	if (!step) return [];
	if ("sameCodeAs" in step) return [`  the same code as ${step.sameCodeAs}`];
	const paths = step.changes.map((each) => each.path);
	const named = paths.slice(0, STEP_PATHS_MOST).join(", ");
	const why = step.isParent
		? ", its parent"
		: step.since === ORIGINAL_NAME
			? ""
			: ", added before it";
	return [
		`  vs ${step.since}${why}: ${sizeWords(step.changes)}${named && ` (${named}${paths.length > STEP_PATHS_MOST ? ", …" : ""})`}`,
	];
}
const STEP_PATHS_MOST = 3;

/** `original · main a41c9e2 pinned` */
function originalHead(original: VersionRecord): string {
	const ref = original.ref === original.commit ? "" : `${original.ref} `;
	return `${original.name} · ${ref}${shortCommit(original)} pinned`;
}

/** `installing… serving :47412… ready 34 s`, or `ready :47412` when it was up already. */
function servedWords(served: Served): string {
	if (served.reused) return `ready :${served.port}`;
	return `${served.installed ? "installing… " : ""}serving :${served.port}… ready ${Math.round(served.readyMs / 1000)} s`;
}

function stateWords(version: VersionRecord): string {
	if (version.port && version.pid && processIsAlive(version.pid))
		return `ready :${version.port}`;
	return isWorktreeGone(version) ? "missing: its worktree is gone" : "stopped";
}

function originalLine(original: VersionRecord): string {
	return `${originalHead(original)} · ${stateWords(original)}`;
}

function listedLines(version: VersionRecord, step?: VersionStep): string[] {
	if (version.original) return [originalLine(version)];
	return [
		`${versionHead(version)} · ${stateWords(version)}`,
		...stepLine(step),
		...(version.why ? [`  why: ${version.why}`] : []),
		`  worktree: ${version.worktree}`,
		...version.changes.map(
			(each) => `  ${each.path} +${each.added} −${each.removed}`,
		),
	];
}
