// What stands for a lab's rounds as they are, so it is read again only when they changed (redesign#D9, 3.4).
import type { ExperimentCallRounds } from "@graph-bench/contracts";
import { useMemo } from "react";

/** By lab: another string when a round of it was sent, answered or graded. */
export const useRoundsVersions = (
	calls: ExperimentCallRounds[],
): Map<string, string> =>
	useMemo(
		() => new Map(calls.map((call) => [call.lab, JSON.stringify(call.rounds)])),
		[calls],
	);
