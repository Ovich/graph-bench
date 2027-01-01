// What is read of a replay before one is sent: what a case's would cost and how long it would take, from the calls recorded.
import { estimateSample } from "./replay-estimate";

export type { Estimate } from "./replay-estimate";

export const ReplayReading = {
	estimate: estimateSample,
};
