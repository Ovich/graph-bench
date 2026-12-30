// versions (node-replay §3): a version is code at a commit, served by an Agent Server from a worktree of the bench's own.
// Hides the processes, the ports, the installs and the copied files: callers name a version and get its URL.
// Imports only lib/, records/ and packages/*.
import { join } from "node:path";
import type { Records } from "../records";
import { REPLAY_MINUTES_DEFAULT } from "./consts";
import {
	benchFileOf,
	benchFilesFolderOf,
	HOOK_SETTINGS_FILE,
	hookSettingsOf,
	isPriced,
	projectPlaceOf,
	servedGraphIdsOf,
	settingsFileOf,
	settingsLineOf,
	writeDollarsADay,
	writeHookSettings,
} from "./project-config";
import { endedOnItsAddressFile, serverFailureLines } from "./server-failure";
import {
	changesBetween,
	commitsSince,
	diffBetween,
	freeBranch,
	isBuiltOn,
	isCheckout,
	isSameCommit,
	namesCommit,
	refNamed,
} from "./version-git";
import {
	committedIn,
	dropUnusedFolders,
	dropVersionsFolder,
	packagesLacking,
	pinOriginal,
	removeFolders,
	replayRequiresOf,
	serve,
	stop,
	uncommittedText,
	versionHeldAs,
	versionLogsOf,
	versionNamed,
	versionOfCommit,
	versionServedFolder,
	versionsAt,
} from "./version-lifecycle";
import { logNameOf } from "./version-logs";
import {
	dropOldSeeds,
	dropSeedFile,
	endServersForInstanceStop,
	endServersLeft,
	isKeepingServers,
	isRunOnServers,
	stopServersUnused,
	storeSeedsFolderOf,
	usesServers,
	versionCaptureFolderOf,
	writeSeedFile,
} from "./version-server";
import { WorkFolders } from "./work-folder-owner";

export {
	REPLAY_MINUTES_DEFAULT,
	SEEDED_RUN_PREFIX,
	VERSIONS_CAPTURE_FOLDER,
} from "./consts";
export { answeredErrorIn, logSizeOf } from "./server-failure";
export type {
	Committed,
	StoppedServer,
	VersionsAt,
} from "./version-lifecycle";
export {
	FIX_AT_LOAD,
	VersionNotReady,
	VersionRefused,
	VersionServerEnded,
} from "./version-refused";
export type { Served, VersionHook } from "./version-server";

export const Versions = {
	/** A command's versions: its records, its folder, and where what is said of its files goes. */
	at: versionsAt,
	committedIn,
	uncommittedText,
	ofCommit: versionOfCommit,
	heldAs: versionHeldAs,
	isCheckout,
	isBuiltOn,
	commitsSince,
	freeBranch,
	refNamed,
	/** Why its packages cannot be installed in the bench's copy. */
	packagesLacking,
	pinOriginal,
	serve,
	/** The folder a version's server runs in. */
	servedFolderOf: versionServedFolder,
	stop,
	/** IS-1: the instance stopping ends its servers' trees first and starts none again. */
	endServersForInstanceStop,
	endServersLeft,
	isKeepingServers,
	isRunOnServers,
	stopServersUnused,
	usesServers,
	named: versionNamed,
	/** Two commits name the same code: equal, or one a short form of the other. */
	isSameCommit,
	/** X-1: a ref another name for a commit (`main`, then its sha): the same original. */
	namesCommit,
	logsOf: versionLogsOf,
	/** V7-2: the log its server writes, named by its short commit (the original's `original`), as every experiment reads it. */
	serverLogOf: (
		records: Pick<Records, "project">,
		version: Parameters<typeof logNameOf>[0],
	) => join(versionLogsOf(records), `${logNameOf(version)}.log`),
	/** Its server's log ends on langgraph's own start failing, never on the version's code. */
	endedOnItsAddressFile,
	/** T59a: the bench's worktrees unused for long that no unfinished experiment needs, removed at a start. */
	dropUnusedFolders,
	/** T63: a `versions` folder no bench serves from, its worktrees and installs, removed; the bytes freed. */
	dropVersionsFolder,
	/** T59a, `purge --all`: every worktree of the bench's own removed by the bench, its servers stopped first. */
	removeFolders,
	/** One commit's code against another's: the files with their counts, or their lines too. */
	changesBetween,
	diffBetween,
	replayRequires: replayRequiresOf,
	/** The `hook.json` a capture folder of the project at `folder` takes (store-capture §5). */
	hookSettingsOf,
	servedGraphIdsOf,
	/** Writes a capture folder's `hook.json` from the project at a folder, when it says something new. */
	writeHookSettings,
	HOOK_SETTINGS_FILE,
	/** Where a version server's hook writes: `capture/versions/<version>/`. */
	captureFolderOf: versionCaptureFolderOf,
	/** Where replays' seed files go, `<replay id, URI-encoded>.json`: the version servers' `GBENCH_STORE_SEEDS`. */
	storeSeedsFolderOf,
	writeSeedFile,
	dropSeedFile,
	dropOldSeeds,
	/** Whose the folders versions are written in are: kept by `start` and `try`, read by every line typed in one. */
	workFolders: WorkFolders,
	/** The project's gbench.json, read now: `store.seed`, `tags` among its keys. */
	placeOf: projectPlaceOf,
	/** How long one of the project's replays may run, in minutes. */
	replayMinutesOf: (folder: string): number =>
		projectPlaceOf(folder).config.replayMinutesAtMost ?? REPLAY_MINUTES_DEFAULT,
	/** Whether a value is a model's whole price. */
	isPriced,
	settingsFileOf,
	settingsLineOf,
	writeDollarsADay,
	benchFilesFolderOf,
	benchFileOf,
	/** V1-51: what a run that failed on a bench server adds: its log's first error, how those servers get their environment. */
	failureLinesOf: serverFailureLines,
};

export type { PriceColumns, PriceRow } from "./project-config";
