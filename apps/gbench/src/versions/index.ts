import { join } from "node:path";
import type { Records } from "../records";
import { VersionsReading } from "./reading";
import { logNameOf } from "./reading/version-logs";
import { writeDollarsADay, writeHookSettings } from "./settings-written";
import {
	committedIn,
	dropUnusedFolders,
	dropVersionsFolder,
	packagesLacking,
	pinOriginal,
	removeFolders,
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
	answeredErrorIn,
	FIX_AT_LOAD,
	logSizeOf,
	type PriceColumns,
	type PriceRow,
	REPLAY_MINUTES_DEFAULT,
	SEEDED_RUN_PREFIX,
	VERSIONS_CAPTURE_FOLDER,
	VersionNotReady,
	VersionRefused,
	VersionServerEnded,
} from "./reading";
export type {
	Committed,
	StoppedServer,
	VersionsAt,
} from "./version-lifecycle";
export type { Served, VersionHook } from "./version-server";

export const Versions = {
	...VersionsReading,
	/** A command's versions: its records, its folder, and where what is said of its files goes. */
	at: versionsAt,
	committedIn,
	uncommittedText,
	ofCommit: versionOfCommit,
	heldAs: versionHeldAs,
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
	/** Writes a capture folder's `hook.json` from the project at a folder, when it says something new. */
	writeHookSettings,
	/** Where a version server's hook writes: `capture/versions/<version>/`. */
	captureFolderOf: versionCaptureFolderOf,
	/** Where replays' seed files go, `<replay id, URI-encoded>.json`: the version servers' `GBENCH_STORE_SEEDS`. */
	storeSeedsFolderOf,
	writeSeedFile,
	dropSeedFile,
	dropOldSeeds,
	/** Whose the folders versions are written in are: kept by `start` and `try`, read by every line typed in one. */
	workFolders: WorkFolders,
	writeDollarsADay,
};
