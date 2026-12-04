// One read API path, read again at each live seq; the last value kept while the next is read.
import { useEffect, useState } from "react";
import { type JsonReading, readJson } from "./read-json";

/** `path` undefined reads nothing; an answer for an earlier path is dropped. */
export function useReadJson<T>(
	path: string | undefined,
	liveSeq: number,
): JsonReading<T> | undefined {
	const [reading, setReading] = useState<
		{ path: string; reading: JsonReading<T> } | undefined
	>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads the path again (see-graph#D25).
	useEffect(() => {
		if (!path) return;
		let current = true;
		readJson<T>(path).then((answer) => {
			if (current) setReading({ path, reading: answer });
		});
		return () => {
			current = false;
		};
	}, [path, liveSeq]);
	return reading && reading.path === path ? reading.reading : undefined;
}
