// What the Calls footer says of the calls the bench cannot see, by the capture hook's state in the run's server
// (one-design C5, as `gbench doctor` says it): with the hook active or loaded the calls are read where they leave the
// process, so the old limit is not told; only with the hook off or in bypass (or unreported) it is.
import type { ServerCaptureState } from "@graph-bench/contracts";

export const CALLS_NOT_SEEN_NOTE = "calls made outside LangChain are not seen";

export function callsCaptureNoteOf(
	capture: ServerCaptureState | undefined,
): string {
	switch (capture) {
		case "active":
			return "capture on: model calls are read where they leave the process";
		case "loaded":
			return "capture loaded, no model call yet";
		case "bypass":
		case "off":
		case undefined:
			return CALLS_NOT_SEEN_NOTE;
	}
}
