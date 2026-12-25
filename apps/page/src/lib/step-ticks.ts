// Which steps the State page's head names: as many as fit the room the steps have, by the widest number's width, at a
// round interval (1, 2, 5, 10, 20, 50, …); the step shown always, its neighbours within one interval left unnamed.

/** One digit, and the room around a number (its padding and a gap), in pixels at the head's size. */
const DIGIT_PX = 7;
const AROUND_PX = 12;

const ROUND = [1, 2, 5];

/** The smallest round interval at least `at`. */
function roundUp(at: number): number {
	for (let scale = 1; ; scale *= 10)
		for (const each of ROUND) if (each * scale >= at) return each * scale;
}

/** Every how many steps a number is written, in `width` pixels (none measured yet: as many as 14 fit). */
export function tickEvery(
	count: number,
	width: number,
	widest: number,
): number {
	if (count <= 1) return 1;
	const room = String(widest).length * DIGIT_PX + AROUND_PX;
	const fits = width > 0 ? Math.max(1, Math.floor(width / room)) : 14;
	return roundUp(Math.ceil(count / fits));
}

/** Whether the step at `index` is named: on the interval, clear of the shown one; the shown one always. */
export function isNamed(
	index: number,
	every: number,
	shown: number | undefined,
): boolean {
	if (index === shown) return true;
	if (index % every !== 0) return false;
	return shown === undefined || Math.abs(index - shown) >= every;
}
