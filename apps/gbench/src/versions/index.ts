// versions (node-replay §3): a version is code at a commit, served by an Agent Server from a worktree of the bench's own.
// Hides the processes, the ports, the installs and the copied files: callers name a version and get its URL.
// Imports only lib/, records/ and packages/*.
import { join } from "node:path";
import type { Records } from "../records";
import { dataVersionAt } from "./data-version";
import {
	benchFileOf,
	benchFilesFolderOf,
	HOOK_SETTINGS_FILE,
	hookSettingsOf,
	projectPlaceOf,
	servedGraphIdsOf,
	writeHookSettings,
} from "./project-config";
import { serverFailureLines, serverLogTail } from "./server-failure";
import {
	changesBetween,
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
	packagesOf,
	parentNameOf,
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
	storeSeedsFolderOf,
	versionCaptureFolderOf,
	writeSeedFile,
} from "./version-server";

export { SEEDED_RUN_PREFIX, VERSIONS_CAPTURE_FOLDER } from "./consts";
export type {
	Committed,
	StoppedServer,
	VersionsAt,
} from "./version-lifecycle";
export {
	FIX_AT_LOAD,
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
	freeBranch,
	refNamed,
	/** What its packages are installed with in the bench's copy, or why they cannot be. */
	packagesOf,
	pinOriginal,
	serve,
	/** The folder a version's server runs in. */
	servedFolderOf: versionServedFolder,
	stop,
	/** IS-1: the instance stopping ends its servers' trees first and starts none again. */
	endServersForInstanceStop,
	named: versionNamed,
	/** Two commits name the same code: equal, or one a short form of the other. */
	isSameCommit,
	/** X-1: a ref another name for a commit (`main`, then its sha): the same original. */
	namesCommit,
	parentOf: parentNameOf,
	logsOf: versionLogsOf,
	/** V7-2: the log its server writes, named by its short commit (the original's `original`), as every experiment reads it. */
	serverLogOf: (
		records: Pick<Records, "project">,
		version: Parameters<typeof logNameOf>[0],
	) => join(versionLogsOf(records), `${logNameOf(version)}.log`),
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
	/** The project's gbench.json, read now: `dataVersion`, `store.seed`, `tags` among its keys. */
	placeOf: projectPlaceOf,
	benchFilesFolderOf,
	benchFileOf,
	dataVersionAt,
	/** V1-51: what a run that failed on a bench server adds: its log's first error, how those servers get their environment. */
	failureLinesOf: serverFailureLines,
	/** C3-3: a server log's last lines, its header left out. */
	logTailOf: serverLogTail,
};
