// One read API path, read again at each live seq; the last value kept while the next is read, and when it fails.
import { useEffect, useRef, useState } from "react";
import { type JsonReading, type RepeatedRead, repeatedRead } from "./read-json";

/** `path` undefined reads nothing; an answer for an earlier path is dropped. Read again when `at` changes. */
export function useReadJson<T>(
	path: string | undefined,
	at: number | string,
): JsonReading<T> | undefined {
	const [reading, setReading] = useState<
		{ path: string; reading: JsonReading<T> } | undefined
	>(undefined);
	const read = useRef<RepeatedRead>(undefined);
	useEffect(() => {
		if (!path) return;
		const made = repeatedRead<T>(path, (answer) =>
			setReading({ path, reading: answer }),
		);
		read.current = made;
		return () => {
			made.stop();
			read.current = undefined;
		};
	}, [path]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads the path again (see-graph#D25).
	useEffect(() => {
		read.current?.again();
	}, [path, at]);
	return reading && reading.path === path ? reading.reading : undefined;
}
