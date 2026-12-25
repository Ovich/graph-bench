// Long work cut into slices (rule 0f): the bench answers one command at a time, so a read of hundreds of runs lets a
// waiting one in between two of them.

/** How long a read holds the instance at once before it lets a verb or a page's read in. */
const SLICE_MS = 20;

/** `await` it between two pieces of the work: it lets the others in once the slice is over, else goes straight on. */
export function workSlices(): () => Promise<void> | undefined {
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
