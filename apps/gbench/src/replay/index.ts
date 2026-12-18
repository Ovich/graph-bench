// replay (node-replay §3): one sample, a case replayed on a version's own server with every model call recorded
// (node-replay#D5, #D7). Hides the threads, the state writes, the stream and its fold; an experiment's rounds call it N times.
import { checkReplay } from "./replay-check";
import { estimateSample } from "./replay-estimate";
import { capturedOfRecords, replayOnce } from "./replay-once";

export type { ReplayTarget } from "./replay-check";
export { ReplayFailed, ReplayRefused } from "./replay-refused";
export { replayHoldSeconds, replayVerb } from "./replay-verb";
export { SampleFold } from "./sample-fold";
export { showSampleAnswer } from "./sample-show";

export const Replay = {
	check: checkReplay,
	estimate: estimateSample,
	replayOnce,
	capturedOf: capturedOfRecords,
};
