// The one thread whose runs are shown, in every view's bar: pressed, every thread's are again.
import type { RunsPlace } from "./runs-place";

export function ThreadChip({ place }: { place: RunsPlace }) {
	if (place.thread === undefined) return null;
	return (
		<button
			type="button"
			className="dt-chip thread-chip"
			aria-pressed="true"
			title={`only the runs of thread ${place.thread}; press for every thread`}
			data-component="thread-chip"
			data-testid="thread-chip"
			onClick={() => place.onThread(undefined)}
		>
			thread {place.threadWord(place.thread)} ×
		</button>
	);
}
