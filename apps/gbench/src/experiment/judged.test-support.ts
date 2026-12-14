// For the tests of what a decision does, whatever it rests on: the version compared by judges first, as an agent does.
import type { VerbHandler } from "../lib/verb-handler";
import type { Records } from "../records";
import { decideVerb } from ".";
import { versionOfVariant } from "./experiment-versions";

/** `decide`, after a finished comparison of the version with the original, unless it has one or a peer files. */
export const decideJudged: VerbHandler<Records> = async (context, request) => {
	const { records } = context;
	const experiment = records.experiments.current();
	const variant = (request.args[0] ?? "").replace(/^v:/, "");
	const version = experiment && versionOfVariant(context, experiment, variant);
	if (
		version &&
		request.flags.by === undefined &&
		!records.comparisons
			.of(experiment.id)
			.some((each) => each.a === version.key)
	) {
		const id = records.comparisons.add(
			{ experiment: experiment.id, a: version.key, b: "original" },
			[],
			() => ({
				kind: "full",
				criteria: [],
				failed: { a: 0, b: 0 },
				isShort: false,
				messagesLeftOut: 0,
				casesShared: 0,
				found: "better",
				// borne out already: what these tests are about is the decisions
				confirms: true,
				facts: {},
				files: [],
			}),
		);
		records.comparisons.pick(id, [], { isEnded: true });
	}
	return decideVerb(context, request);
};
