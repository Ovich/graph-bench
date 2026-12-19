// versions (node-replay §3): a version is code at a commit, served by an Agent Server from a worktree of the bench's own.
// Hides the processes, the ports, the installs and the copied files: callers name a version and get its URL.
// Imports only lib/, records/ and packages/*.
import {
	freeBranch,
	isBuiltOn,
	isCheckout,
	isSameCommit,
	refNamed,
} from "./version-git";
import {
	committedIn,
	parentNameOf,
	pinOriginal,
	replayRequiresOf,
	serve,
	stop,
	versionDiffOf,
	versionHeldAs,
	versionNamed,
	versionOfCommit,
	versionsAt,
} from "./version-lifecycle";
import { servingsOf, startingMark } from "./version-server";

export type { ProjectConfig } from "./project-config";
export type {
	Committed,
	StoppedServer,
	VersionsAt,
} from "./version-lifecycle";
export { VersionRefused } from "./version-refused";
export type { Served } from "./version-server";

export const Versions = {
	/** A command's versions: its records, its folder, and where what is said of its files goes. */
	at: versionsAt,
	committedIn,
	ofCommit: versionOfCommit,
	heldAs: versionHeldAs,
	isCheckout,
	isBuiltOn,
	freeBranch,
	refNamed,
	pinOriginal,
	serve,
	stop,
	named: versionNamed,
	/** Two commits name the same code: one comparison, one code a version (node-replay FIX8). */
	isSameCommit,
	parentOf: parentNameOf,
	/** The version's code against the original, for the page's diff (node-replay T11). */
	diffOf: versionDiffOf,
	replayRequires: replayRequiresOf,
	/** Each version's server as the page shows it: ready, starting since, stopped (node-replay T10). */
	servings: servingsOf,
	/** Moves when a version starts or is done starting: the live feed's cue to read the servings again (GUI-13). */
	startingMark,
};
