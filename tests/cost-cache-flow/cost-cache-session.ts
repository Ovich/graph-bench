// What each cost-cache flow test stands on (cost-cache#D22): sprint 3's gbench session, beside the examples served
// against their stand-in, each story on a topic of its own so it starts cold (D9); the stand-in is never reset.
export {
	callRowsOf,
	capSet,
	FLOW_TEST_LIMIT_MS,
	gbenchSession,
	runAddressOf,
	servedExamples,
	skipReasonOf,
} from "../calls-flow/gbench-session";

/** A research input on a topic no earlier run used, so its calls start cold. */
export const coldTopicInput = (story: string) => ({
	topic: `cost-cache flow ${story} ${crypto.randomUUID()}`,
	fanout: 2,
});

/** The lines of a `--cache` answer that name one call (`0001  plan  written …`). */
export const cacheCallLinesOf = (out: string) =>
	out.split(/\r?\n/).filter((line) => /^\s*\d{4}\s/.test(line));
