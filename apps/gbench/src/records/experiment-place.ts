// Several experiments open at once: each has a place of its own, where it is the only open one. A project's records seen
// from a place (`Records.inPlace`) are the same records, but for what one open experiment owns: which experiment runs, the
// marks of its line at work, its original's commit and its versions' servers. The first place, "", is the project's own,
// kept where it always was; an experiment opened beside another (`gbench start <file> --beside`) has its file's.
import { createHash } from "node:crypto";
import type { Records, RecordsReader } from ".";
import { LINE_MARKS } from "./consts";
import type { ExperimentRecord } from "./experiments-records";
import type { VersionRecord, VersionServing } from "./versions-records";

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
interface KeptVersions {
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
		...(place ? ownOf(whole, place) : {}),
	};
	wholeOfView.set(view, whole);
	views.set(place, view);
	return view;
}

/** What a place beside the first has in the stead of the project's. */
function ownOf(whole: RecordsReader, place: string) {
	const { meta, versions } = whole as Records;
	const keyOf = (key: string) =>
		OF_A_PLACE.has(key) ? `${key}:${place}` : key;
	const keptKey = `versions_in:${place}`;
	const kept = (): KeptVersions =>
		JSON.parse(meta.get(keptKey) || '{"serving":{}}');
	const keep = (change: Partial<KeptVersions>) =>
		meta.set(keptKey, JSON.stringify({ ...kept(), ...change }));
	const here = (
		{ port: _port, pid: _pid, log: _log, ...version }: VersionRecord,
		{ serving }: KeptVersions,
	): VersionRecord => ({ ...version, copied: [], ...serving[version.name] });
	return {
		// the project's own beneath: its folder is the checkout's that used it last
		project: Object.assign(Object.create(whole.project), {
			place,
		}) as RecordsReader["project"],
		meta: {
			...meta,
			get: (key: string) => meta.get(keyOf(key)),
			set: (key: string, value: string) => meta.set(keyOf(key), value),
		},
		versions: {
			...versions,
			get: (name: string): VersionRecord | undefined => {
				const its = kept();
				if (its.original?.name === name) return here(its.original, its);
				const found = versions.get(name);
				return found && !found.original ? here(found, its) : undefined;
			},
			list: (): VersionRecord[] => {
				const its = kept();
				return [
					...(its.original ? [its.original] : []),
					...versions.list().filter((each) => !each.original),
				].map((each) => here(each, its));
			},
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
				keep({ serving: { ...kept().serving, [name]: serving } }),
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
