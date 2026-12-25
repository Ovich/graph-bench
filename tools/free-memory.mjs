// The machine's free memory, for the tools that run heavy suites beside other work: this suite runs out of memory long
// before it runs out of processors.
import { freemem } from "node:os";

const LOOK_EVERY_MS = 2_000;
/** Short this long before it counts: a browser's start dips and comes back. */
const SHORT_FOR_MS = 10_000;

export const freeMB = () => Math.round(freemem() / 1024 / 1024);

/**
 * Calls `onShort` once, with what is free, when less than `keepMB` has been free for 10 s; what ends the watch.
 * @param {number} keepMB
 * @param {(free: number) => void} onShort
 * @param {{ free?: () => number, everyMs?: number, forMs?: number }} [how] a test's own reading and pace
 * @returns {() => void}
 */
export function whenShort(
	keepMB,
	onShort,
	{ free = freeMB, everyMs = LOOK_EVERY_MS, forMs = SHORT_FOR_MS } = {},
) {
	let shortSince = 0;
	const timer = setInterval(() => {
		const now = free();
		if (now >= keepMB) {
			shortSince = 0;
			return;
		}
		shortSince ||= Date.now();
		if (Date.now() - shortSince < forMs) return;
		clearInterval(timer);
		onShort(now);
	}, everyMs);
	timer.unref?.();
	return () => clearInterval(timer);
}
