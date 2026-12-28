// An open lab's read: at each live event, and every 2 s while it is shown, so an edited file appears by itself. What
// did not change keeps its identity, so it is not drawn again: what is open, scrolled or typed stays.
import type { LabPage } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { isNotThere } from "../lib/read-problem";
import { useRetriedRead } from "../lib/use-read-json";

const EVERY_MS = 2_000;

/** `now`, with every part that equals its part in `was` being that part of `was`. */
export function keptFrom<T>(was: T | undefined, now: T): T {
	if (was === now) return now;
	if (
		typeof was !== "object" ||
		typeof now !== "object" ||
		was === null ||
		now === null ||
		Array.isArray(was) !== Array.isArray(now)
	)
		return now;
	const before = was as Record<string, unknown>;
	const entries = Object.entries(now).map(
		([key, value]) => [key, keptFrom(before[key], value)] as const,
	);
	const isSame =
		entries.length === Object.keys(before).length &&
		entries.every(([key, value]) => key in before && before[key] === value);
	if (isSame) return was;
	return (
		Array.isArray(now)
			? entries.map(([, value]) => value)
			: Object.fromEntries(entries)
	) as T;
}

export const labPathOf = (name: string): string =>
	`/api/labs/${encodeURIComponent(name)}`;

export function useLabPage(name: string | undefined, liveSeq: number) {
	const path = name === undefined ? undefined : labPathOf(name);
	const [tick, setTick] = useState(0);
	const read = useRetriedRead<LabPage>(path, `${liveSeq}:${tick}`);
	const { reading } = read;
	const isMissing =
		reading !== undefined &&
		"problem" in reading &&
		isNotThere(reading.problem);
	useEffect(() => {
		// a lab that is not there is asked for again at a live event only
		if (!path || isMissing) return;
		const timer = setInterval(() => {
			if (!document.hidden) setTick((count) => count + 1);
		}, EVERY_MS);
		return () => clearInterval(timer);
	}, [path, isMissing]);
	const kept = useRef<{ path: string; page: LabPage }>(undefined);
	if (path && reading && "value" in reading) {
		const was = kept.current?.path === path ? kept.current.page : undefined;
		kept.current = { path, page: keptFrom(was, reading.value) };
	}
	const page = kept.current?.path === path ? kept.current?.page : undefined;
	return { ...read, page, isMissing };
}
