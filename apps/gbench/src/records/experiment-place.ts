// Several experiments open at once: each has a place of its own, where it is the only open one. A project's records seen
// from a place (`Records.inPlace`) are the same records, but for what one open experiment owns: which experiment runs, the
// marks of its line at work, its original's commit and its versions' servers. The first place, "", is the project's own,
// kept where it always was; an experiment opened beside another (`gbench start <file> --beside`) has its file's.
import { createHash } from "node:crypto";
import { LINE_MARKS } from "./consts";
import type { ExperimentRecord } from "./experiments-records";
import type { RecordsReader } from "./reader";
import type {
	VersionRecord,
	VersionServing,
	versionReadsOf,
} from "./versions-records";

const PLACE_CHARS = 8;
/** The place of an experiment opened beside another: its file's, so two opened at once never share one. */
export const placeOfFile = (path: string): string =>
	createHash("sha256").update(path).digest("hex").slice(0, PLACE_CHARS);

export const placeOf = (
	experiment: Pick<ExperimentRecord, "setup"> | undefined,
): string => experiment?.setup.place ?? "";

/** What a line leaves by experiment already is one for all of them. */
const OF_A_PLACE: ReadonlySet<string> = new Set(
	Object.values(LINE_MARKS).filter((key) => key !== LINE_MARKS.versionStops),
);

/** What a place keeps of the versions: its original, and each version's server there. */
export interface KeptVersions {
	original?: VersionRecord;
	serving: Record<string, VersionServing>;
}

const viewsOf = new WeakMap<object, Map<string, unknown>>();
const wholeOfView = new WeakMap<object, object>();

/** The records a view of a place was made from: what is remembered by them (a checkout's servers, its runs) is found there. */
export const wholeOf = <R extends object>(records: R): R =>
	(wholeOfView.get(records) as R | undefined) ?? records;

/** The records as the experiment of this place sees them. */
export function inPlace<R extends RecordsReader>(from: R, place: string): R {
	const whole = wholeOf(from);
	const views = viewsOf.get(whole) ?? new Map<string, unknown>();
	viewsOf.set(whole, views);
	const known = views.get(place) as R | undefined;
	if (known) return known;
	const { experiments } = whole;
	const view = {
		...whole,
		experiments: {
			...experiments,
			running: () => experiments.running(place),
			current: () => experiments.current(place),
		},
		...(place
			? {
					...whole.ownIn(place),
					// the project's own beneath: its folder is the checkout's that used it last
					project: Object.assign(Object.create(whole.project), { place }),
				}
			: {}),
	};
	wholeOfView.set(view, whole);
	views.set(place, view);
	return view;
}

/** What a line leaves, but the judge files handed out: a long list, its readers ask for it parsed. */
const LINE_KEYS: ReadonlySet<string> = new Set(
	Object.values(LINE_MARKS).filter((key) => key !== LINE_MARKS.handedOut),
);

/** The key a place keeps a mark by. */
export const keyIn = (place: string, key: string): string =>
	place && OF_A_PLACE.has(key) ? `${key}:${place}` : key;

/** Where a place beside the first keeps its versions. */
export const versionsKey = (place: string): string => `versions_in:${place}`;

/**
 * The records as each of these places sees them, what a line leaves there read once for all of them; and a place's own
 * original, its servers aside, as text: "" where it is the project's.
 */
export function placesAsKept<R extends RecordsReader>(
	from: R,
	places: readonly string[],
): (place: string) => { records: R; original: string } {
	const each = [...new Set(["", ...places])];
	const kept = from.meta.getAll(
		each.flatMap((place) => [
			...[...LINE_KEYS].map((key) => keyIn(place, key)),
			versionsKey(place),
		]),
	);
	const seen = new Map(
		each.map((place) => {
			const its = inPlace(from, place);
			const { original }: KeptVersions = JSON.parse(
				kept.get(versionsKey(place)) || '{"serving":{}}',
			);
			const get = (key: string) =>
				LINE_KEYS.has(key) ? kept.get(keyIn(place, key)) : its.meta.get(key);
			return [
				place,
				{
					records: { ...its, meta: { ...its.meta, get } },
					original: original ? JSON.stringify(original) : "",
				},
			] as const;
		}),
	);
	return (place) => seen.get(place) as { records: R; original: string };
}

export interface KeptByKey {
	get(key: string): string | undefined;
	getAll(keys: readonly string[]): ReadonlyMap<string, string>;
	parsed(key: string): unknown;
}

/** What a place's own versions and marks are read of. */
type OfPlaces = ReturnType<typeof versionReadsOf> & {
	meta: KeptByKey;
};

/** A place's own versions, as it keeps them. */
export const versionsKeptIn = (
	{ meta }: OfPlaces,
	place: string,
): KeptVersions => JSON.parse(meta.get(versionsKey(place)) || '{"serving":{}}');

/** What a place beside the first has in the stead of the project's, read; whoever writes has `placeWritesOf`. */
export function placeReadsOf(whole: OfPlaces, place: string) {
	const { versions } = whole;
	const here = (
		{ port: _port, pid: _pid, log: _log, ...version }: VersionRecord,
		{ serving }: KeptVersions,
	): VersionRecord => ({ ...version, copied: [], ...serving[version.name] });
	return {
		meta: {
			...whole.meta,
			get: (key: string) => whole.meta.get(keyIn(place, key)),
			parsed: (key: string) => whole.meta.parsed(keyIn(place, key)),
		},
		versions: {
			...versions,
			get: (name: string): VersionRecord | undefined => {
				const its = versionsKeptIn(whole, place);
				if (its.original?.name === name) return here(its.original, its);
				const found = versions.get(name);
				return found && !found.original ? here(found, its) : undefined;
			},
			list: (): VersionRecord[] => {
				const its = versionsKeptIn(whole, place);
				return [
					...(its.original ? [its.original] : []),
					...versions.list().filter((each) => !each.original),
				].map((each) => here(each, its));
			},
		},
	};
}

/** The records as each place sees them, the project's own first: for whoever sees to every server, or any line. */
export const inEveryPlace = <R extends RecordsReader>(records: R): R[] =>
	wholeOf(records)
		.experiments.places()
		.map((place) => inPlace(records, place));

/** The records as this experiment sees them. */
export const forExperiment = <R extends RecordsReader>(
	records: R,
	experiment: Pick<ExperimentRecord, "setup"> | undefined,
): R => inPlace(records, placeOf(experiment));
