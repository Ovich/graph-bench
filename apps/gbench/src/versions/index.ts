// versions (node-replay §3): a version is code at a commit, served by an Agent Server from a worktree of the bench's own.
// Hides the processes, the ports, the installs and the copied files: callers name a version and get its URL.
// Imports only lib/, records/ and packages/*.
import {
	HOOK_SETTINGS_FILE,
	hookSettingsOf,
	PROJECT_CONFIG_FILE,
	projectPlaceOf,
	servedGraphIdsOf,
	writeHookSettings,
} from "./project-config";
import {
	changesBetween,
	diffBetween,
	freeBranch,
	isBuiltOn,
	isCheckout,
	isSameCommit,
	jsonAt,
	refNamed,
} from "./version-git";
import {
	committedIn,
	packagesOf,
	parentNameOf,
	pinOriginal,
	replayRequiresOf,
	serve,
	stop,
	uncommittedText,
	versionFoldersOf,
	versionHeldAs,
	versionLogsOf,
	versionNamed,
	versionOfCommit,
	versionServedFolder,
	versionsAt,
} from "./version-lifecycle";
import {
	storeSeedsFolderOf,
	versionCaptureFolderOf,
	writeSeedFile,
} from "./version-server";

export { SEEDED_RUN_PREFIX, VERSIONS_CAPTURE_FOLDER } from "./consts";
export type { ProjectConfig } from "./project-config";
export type {
	Committed,
	StoppedServer,
	VersionsAt,
} from "./version-lifecycle";
export { VersionRefused } from "./version-refused";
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
	named: versionNamed,
	/** Two commits name the same code: equal, or one a short form of the other. */
	isSameCommit,
	parentOf: parentNameOf,
	/** The worktrees versions ran in, those there are. */
	foldersOf: versionFoldersOf,
	logsOf: versionLogsOf,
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
	/** The project's gbench.json, read now: `dataVersion`, `store.seed`, `tags` among its keys. */
	placeOf: projectPlaceOf,
	/** What a commit's gbench.json declares its stored data's shape (store-capture §5): a case kept under another is stale. */
	dataVersionAt: (folder: string, commit: string): string | undefined => {
		const held = jsonAt(
			projectPlaceOf(folder).folder,
			commit,
			PROJECT_CONFIG_FILE,
		);
		const declared = (held as { dataVersion?: unknown } | undefined)
			?.dataVersion;
		return typeof declared === "string" ? declared : undefined;
	},
};
