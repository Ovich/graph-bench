// Judge files handed to their judges, and handed back: the turns each has, marked.
import { type HandedOut, isFree, isOut } from "./reading/judge-turns";

/** The files free to hand out now, marked as handed. */
export function handOut(
	files: readonly string[],
	handed: HandedOut,
	now: number,
): string[] {
	const free = files.filter((path) => isFree(path, handed, now));
	for (const path of free)
		handed.set(path, { at: now, times: (handed.get(path)?.times ?? 0) + 1 });
	return free;
}

/** The files out handed back, their judges gone without an answer: free at once, that turn not counted. */
export function handBack(
	files: readonly string[],
	handed: HandedOut,
	now: number,
): void {
	for (const path of files)
		if (isOut(path, handed, now))
			handed.set(path, { at: 0, times: (handed.get(path)?.times ?? 1) - 1 });
}
