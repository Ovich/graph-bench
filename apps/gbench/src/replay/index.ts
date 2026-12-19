// replay (node-replay §3): one sample, a case replayed on a version's own server with every model call recorded
// (node-replay#D5, #D7). Hides the threads, the state writes, the stream and its fold; an experiment's rounds call it N times.
import { graphNodesOf } from "./graph-nodes";
import { checkReplay } from "./replay-check";
import { estimateSample } from "./replay-estimate";
import { capturedOfRecords, replayOnce } from "./replay-once";

export type { GraphNodes } from "./graph-nodes";
export type { AgainLine, ReplayTarget } from "./replay-check";
export {
	ReplayCrashed,
	ReplayFailed,
	ReplayRefused,
	ReplayTooLong,
} from "./replay-refused";
export { noCallsWords, replayHoldSeconds, replayVerb } from "./replay-verb";
export { SampleFold } from "./sample-fold";
export { showSampleAnswer } from "./sample-show";

export const Replay = {
	check: checkReplay,
	estimate: estimateSample,
	replayOnce,
	capturedOf: capturedOfRecords,
	/** The cases' graph and the nodes a rubric may name (NEW-2). */
	graphNodes: graphNodesOf,
};
