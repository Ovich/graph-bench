// A read of the instance kept for as long as its version stands (redesign#D9): a lab, or a variant's context, is read
// again only when its own rounds changed, never at every live seq. Two callers asking the same path at the same
// version share one request.
import { useEffect, useRef, useState } from "react";
import { type JsonReading, readJson } from "../lib/read-json";

const latest = new Map<
	string,
	{
		version: string;
		at: number;
		reading: Promise<JsonReading<unknown>>;
	}
>();

/**
 * The path's reading at this version; a problem is not kept, the next ask tries again. `at` is the live seq it is
 * asked at: with `every`, a reading made at another seq is made again, as the opened idea's lab is at every change.
 */
export function readVersioned<T>(
	path: string,
	version: string,
	at = 0,
	every = false,
): Promise<JsonReading<T>> {
	const held = latest.get(path);
	if (held?.version === version) {
		// a reading made before the first seq arrived (0) stands for it
		if (held.at === 0) held.at = at;
		if (!every || held.at === at)
			return held.reading as Promise<JsonReading<T>>;
	}
	const reading = readJson<T>(path);
	latest.set(path, { version, at, reading });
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

export interface VersionedAsk<Read, Held> {
	id: string;
	path: string;
	version: string;
	/** The live seq now, and whether this one is read again at each (`every`) rather than when its version changes. */
	at?: number;
	every?: boolean;
	/** What is held of the read value; made again only when this one's version changed. */
	hold: (value: Read) => Held;
}

/** Many paths, each read again only when its own version changed; one that cannot be read is missing. */
export function useVersionedReads<Read, Held>(
	asked: VersionedAsk<Read, Held>[],
): Map<string, Held> {
	const [held, setHeld] = useState<Map<string, Held>>(new Map());
	const made = useRef(new Map<string, { version: string; value: Held }>());
	const key = asked
		.map(
			(each) =>
				`${each.id}\t${each.path}\t${each.version}\t${each.every ? each.at : ""}`,
		)
		.join("\n");
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `asked`: it names every id, path and version.
	useEffect(() => {
		let current = true;
		Promise.all(
			asked.map((each) =>
				readVersioned<Read>(each.path, each.version, each.at, each.every),
			),
		).then((readings) => {
			if (!current) return;
			const next = new Map<string, Held>();
			asked.forEach((each, index) => {
				const reading = readings[index];
				if (!reading || !("value" in reading)) return;
				const kept = made.current.get(each.id);
				const value =
					kept?.version === each.version && !each.every
						? kept.value
						: each.hold(reading.value);
				made.current.set(each.id, { version: each.version, value });
				next.set(each.id, value);
			});
			setHeld(next);
		});
		return () => {
			current = false;
		};
	}, [key]);
	return held;
}
