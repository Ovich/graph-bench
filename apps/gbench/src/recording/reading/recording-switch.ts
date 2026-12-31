// Whether the project's runs are recorded, as the page says it, and what the capture hooks said went wrong.

import type { RecordingSwitch } from "@graph-bench/contracts";
import { isAnotherBuildsHook, thisBuildsHook } from "../../capture/reading";
import type { HookErrorsSplit, RecordsReader } from "../../records/reader";

/** A hook build is the one loaded now: this bench's, or the repository's source; one naming none is older. */
const isLoadedNow = (hook: string | null): boolean =>
	hook !== null && !isAnotherBuildsHook(hook);

/** The capture hooks' errors since the bench before this one stopped (T101): never only in a capture file; those of the
 * hook loaded now apart from an older hook's (an error from before an upgrade never counts as now's). */
export const hookErrorsOf = (
	records: Pick<RecordsReader, "hookStatuses"> & {
		recordings: Pick<RecordsReader["recordings"], "keptSince">;
	},
): HookErrorsSplit =>
	records.hookStatuses.errorsSince(records.recordings.keptSince(), isLoadedNow);

export function switchOf(records: RecordsReader): RecordingSwitch {
	const open = records.recordings.current();
	const { now, earlier } = hookErrorsOf(records);
	return {
		on: true,
		...(open ? { id: open.id, since: open.startedAt } : {}),
		...(now ? { hookErrors: now } : {}),
		// an older hook's errors, folded: never red, never counted as now's
		...(earlier
			? {
					hookErrorsEarlier: {
						...earlier,
						before: thisBuildsHook(),
					},
				}
			: {}),
	};
}
