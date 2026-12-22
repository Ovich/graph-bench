// replay (node-replay §3): one sample, a case replayed on a version's own server with every model call recorded
// (node-replay#D5, #D7). Hides the threads, the state writes, the stream and its fold; an experiment calls it many times.

import { Capture } from "../capture";
import { checkReplay } from "./replay-check";
import { estimateSample } from "./replay-estimate";
import { capturedOfRecords, replayOnce, storeOfRecords } from "./replay-once";

export type { ReplayTarget } from "./replay-check";
export {
	ReplayCrashed,
	ReplayFailed,
	ReplayRefused,
	ReplayTooLong,
	ReplayUnreachable,
	ReplayUnsafe,
} from "./replay-refused";
export { SampleFold } from "./sample-fold";

export const Replay = {
	check: checkReplay,
	estimate: estimateSample,
	replayOnce,
	capturedOf: capturedOfRecords,
	storeOf: storeOfRecords,
	/** Why replays of the project at a folder would read an empty store (CLI decision 12): `--dry-run` and `start` refuse. */
	hookRefusal: Capture.storeHookRefusal,
};
