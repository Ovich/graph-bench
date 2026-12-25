// replay (node-replay §3): one sample, a case replayed on a version's own server with every model call recorded
// (node-replay#D5, #D7). Hides the threads, the state writes, the stream and its fold; an experiment calls it many times.

import { checkVersion } from "./replay-check";
import { estimateSample } from "./replay-estimate";
import { capturedOfRecords, replayOnce, storeOfRecords } from "./replay-once";

export type { ReplayTarget } from "./replay-check";
export { ReplayEnded } from "./replay-ended";
export type { Estimate } from "./replay-estimate";
export { SampleFold } from "./sample-fold";

export const Replay = {
	check: checkVersion,
	estimate: estimateSample,
	replayOnce,
	capturedOf: capturedOfRecords,
	storeOf: storeOfRecords,
};
