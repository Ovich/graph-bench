// What is read of a version, a commit's code against another's, and of the project's own settings: git asked, `gbench.json`
// and `langgraph.json` read. Nothing here writes, installs or starts a server: `versions/index.ts` does, on these readings.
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

export {
	REPLAY_MINUTES_DEFAULT,
	SEEDED_RUN_PREFIX,
	VERSIONS_CAPTURE_FOLDER,
} from "./consts";
export type { PriceColumns, PriceRow } from "./project-config";
export { answeredErrorIn, logSizeOf } from "./server-failure";
export {
	FIX_AT_LOAD,
	VersionNotReady,
	VersionRefused,
	VersionServerEnded,
} from "./version-refused";

export const VersionsReading = {
	isCheckout,
	isBuiltOn,
	commitsSince,
	freeBranch,
	refNamed,
	/** Two commits name the same code: equal, or one a short form of the other. */
	isSameCommit,
	/** X-1: a ref another name for a commit (`main`, then its sha): the same original. */
	namesCommit,
	/** Its server's log ends on langgraph's own start failing, never on the version's code. */
	endedOnItsAddressFile,
	/** One commit's code against another's: the files with their counts, or their lines too. */
	changesBetween,
	diffBetween,
	/** The keys a graph's replay requires of a recorded run (`replay.<graph>.requires`, `configurable.<key>`); none without gbench.json. */
	replayRequires: (folder: string, graph: string): string[] =>
		projectPlaceOf(folder).config.replay?.[graph]?.requires ?? [],
	/** The `hook.json` a capture folder of the project at `folder` takes (store-capture §5). */
	hookSettingsOf,
	servedGraphIdsOf,
	HOOK_SETTINGS_FILE,
	/** The project's gbench.json, read now: `store.seed`, `tags` among its keys. */
	placeOf: projectPlaceOf,
	/** How long one of the project's replays may run, in minutes. */
	replayMinutesOf: (folder: string): number =>
		projectPlaceOf(folder).config.replayMinutesAtMost ?? REPLAY_MINUTES_DEFAULT,
	/** Whether a value is a model's whole price. */
	isPriced,
	settingsFileOf,
	settingsLineOf,
	benchFilesFolderOf,
	benchFileOf,
	/** V1-51: what a run that failed on a bench server adds: its log's first error, how those servers get their environment. */
	failureLinesOf: serverFailureLines,
};
