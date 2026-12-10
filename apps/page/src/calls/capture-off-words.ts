// The notice above the Calls trace when not every model call is exact, and the run header's `exact K/M` (field-019#D3,
// prototype `capture-off`): counted from the run's own calls, never from the server's present capture state; only the
// way to turn capture on waits for that state to be `off`.
import type { RunSummary, ServerCaptureState } from "@graph-bench/contracts";

type CaptureCounts = NonNullable<RunSummary["captureCounts"]>;

const totalOf = (counts: CaptureCounts) =>
	counts.exact + counts.stream + counts.state;

/** `exact K/M` (M every model call of the run), only when some call is not exact; undefined otherwise or with no counts. */
export function notAllExactWordsOf(
	counts: CaptureCounts | undefined,
): string | undefined {
	if (!counts) return undefined;
	const total = totalOf(counts);
	return counts.exact < total ? `exact ${counts.exact}/${total}` : undefined;
}

/** The notice's words, or undefined when every model call is exact (or the counts are not served). */
export function captureOffWordsOf(
	counts: CaptureCounts | undefined,
	serverCapture: ServerCaptureState | undefined,
): string | undefined {
	const exactOf = notAllExactWordsOf(counts);
	if (!counts || !exactOf) return undefined;
	const lacks = [
		counts.stream > 0
			? `${counts.stream} from stream: format, tools, params not recorded`
			: "",
		counts.state > 0 ? `${counts.state} rebuilt from state: no request` : "",
	].filter(Boolean);
	const way =
		serverCapture === "off"
			? " Capture is off on this server: gbench capture on, restart the server with the line it prints, and run again for exact calls."
			: "";
	return `capture: ${exactOf} · ${lacks.join(" · ")}.${way}`;
}
