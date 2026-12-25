// A read of the instance kept for as long as its version stands (redesign#D9): a lab, or a variant's context, is read
// again only when its own rounds changed, never at every live seq. Two callers asking the same path at the same
// version share one request.
import { useEffect, useState } from "react";
import { type JsonReading, readJson } from "./read-json";

const latest = new Map<
	string,
	{
		version: string;
		reading: Promise<JsonReading<unknown>>;
	}
>();

/** The path's reading at this version; a problem is not kept, the next ask tries again. */
export function readVersioned<T>(
	path: string,
	version: string,
): Promise<JsonReading<T>> {
	const held = latest.get(path);
	if (held?.version === version) return held.reading as Promise<JsonReading<T>>;
	const reading = readJson<T>(path);
	latest.set(path, { version, reading });
	reading.then((answer) => {
		if ("problem" in answer && latest.get(path)?.reading === reading)
			latest.delete(path);
	});
	return reading;
}

/** One path at one version; the answer for an earlier version is dropped. */
export function useVersionedRead<T>(
	path: string,
	version: string,
): JsonReading<T> | undefined {
	const key = `${path}\t${version}`;
	const [read, setRead] = useState<{
		key: string;
		reading: JsonReading<T>;
	}>();
	useEffect(() => {
		let current = true;
		readVersioned<T>(path, version).then((reading) => {
			if (current) setRead({ key, reading });
		});
		return () => {
			current = false;
		};
	}, [path, version, key]);
	return read?.key === key ? read.reading : undefined;
}
