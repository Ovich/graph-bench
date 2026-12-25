// Long work cut into slices (rule 0f): the bench answers one command at a time, so a read of hundreds of runs lets a
// waiting one in between two of them.

/** How long a read holds the bench before it lets the others in: short, as one piece of a run after it may take 40 ms. */
const SLICE_MS = 5;

/** `await` it between two pieces of the work: it lets the others in once the slice is over, else goes straight on. */
export type Pause = () => Promise<void> | undefined;

export function workSlices(): Pause {
	let started = performance.now();
	return () => {
		if (performance.now() - started <= SLICE_MS) return undefined;
		return new Promise((resolve) =>
			setImmediate(() => {
				started = performance.now();
				resolve();
			}),
		);
	};
}
