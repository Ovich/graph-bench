// What the machinery writes as an experiment opened beside another sees the records (experiment-place.ts): its marks, its
// original and its versions' servers, kept under its place.
import {
	type KeptByKey,
	type KeptVersions,
	keyIn,
	placeReadsOf,
	versionsKeptIn,
	versionsKey,
} from "./experiment-place";
import type { VersionServing, versionWritesOf } from "./versions-records";

/** What a place's own versions and marks are written in. */
type OfPlaces = ReturnType<typeof versionWritesOf> & {
	meta: KeptByKey & { set(key: string, value: string): void };
};

/** What a place beside the first has in the stead of the project's, for whoever writes. */
export function placeWritesOf(whole: OfPlaces, place: string) {
	const reads = placeReadsOf(whole, place);
	const { meta, versions } = whole;
	const keep = (change: Partial<KeptVersions>) =>
		meta.set(
			versionsKey(place),
			JSON.stringify({ ...versionsKeptIn(whole, place), ...change }),
		);
	return {
		meta: {
			...reads.meta,
			set: (key: string, value: string) => meta.set(keyIn(place, key), value),
		},
		versions: {
			...reads.versions,
			put: (version: Parameters<typeof versions.put>[0]) => {
				if (!version.original) return versions.put(version);
				keep({
					original: {
						...version,
						copied: [],
						added: new Date().toISOString(),
					},
				});
			},
			serving: (name: string, serving: VersionServing) =>
				keep({
					serving: {
						...versionsKeptIn(whole, place).serving,
						[name]: serving,
					},
				}),
		},
	};
}
