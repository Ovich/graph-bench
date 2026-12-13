// The labs an experiment was sent from, read for its replies (redesign#D9, 3.4). A lab is read once, then again only
// when its own rounds changed; the opened idea's labs at every change, for its replies are what is being read.
import type { ExperimentCallRounds, LabDetail } from "@graph-bench/contracts";
import { useMemo } from "react";
import { useVersionedReads } from "../lab";

/** What stands for each lab's rounds as they are: another string when one was sent, answered or graded. */
export const useRoundsVersions = (
	calls: ExperimentCallRounds[],
): Map<string, string> =>
	useMemo(
		() => new Map(calls.map((call) => [call.lab, JSON.stringify(call.rounds)])),
		[calls],
	);

/** The experiment's labs. One is read again when its own rounds changed; the opened idea's, at every change. */
export function useLabs(
	calls: ExperimentCallRounds[],
	openedLabs: string[],
	liveSeq: number,
): Map<string, LabDetail> {
	const versions = useRoundsVersions(calls);
	return useVersionedReads<LabDetail, LabDetail>(
		calls.map((call) => ({
			id: call.lab,
			path: `/api/labs/${encodeURIComponent(call.lab)}`,
			version: openedLabs.includes(call.lab)
				? `${versions.get(call.lab)}@${liveSeq}`
				: (versions.get(call.lab) ?? ""),
			hold: (lab) => lab,
		})),
	);
}
