// What one Activity row does to the page, pure: it marks a graph or the Experiments entry. It never changes the place
// shown (the human, 2026-12-14): a page opened with no place lands once, where the agent last worked; after that only
// the human moves it.
import type {
	ActivityRow,
	ExperimentAct,
	GraphMark,
	LabRound,
} from "@graph-bench/contracts";

/** Where the page is: a graph's place, or the Experiments screen's (call-labs#D26). */
export type PageAddress = GraphPlace | LabPlace;

/** A graph and, when one is picked, a run of it and a model call of the run (calls#D21). */
export interface GraphPlace {
	graphId: string;
	run?: string;
	/** A model call's address part, `0002`. */
	call?: string;
	/** State opened from a Client `change` row: the state write it points at, and the row to go back to (one-design#D13). */
	fromClient?: FromClient;
}

/** What a Client `change` row says to State: its channel, the step it was written at, and the row's number in Client's OUT. */
export interface FromClient {
	channel: string;
	step: number;
	row: number;
}

/** The Experiments screen: a lab, `""` with none picked, or an experiment, `exp:<n>` (experiments#D24), and the round the human opened (v2-F11). */
export interface LabPlace {
	lab: string;
	experiment?: string;
	/** The person's calibration of the experiment's graders, a place of its own (criterion-verdicts#D4). */
	calibration?: true;
	/** With `calibration`: the criterion whose disagreements are shown. */
	disagreements?: string;
	/** The picker opened on it, when it was pressed: several wait for the human. */
	choose?: number;
	/** `try`: one of its replies, by its number. */
	round?: LabRoundRef & {
		try?: number;
		/** Opened as a case in its version's panel. */
		case?: true;
	};
	/** A comparison, and the pair of it that is read; with no experiment named, the comparison says whose it is. */
	comparison?: {
		n: number;
		pair?: number;
		/** A reply, `v:<variant>/t:<n>`: the pair that read it is opened first. */
		reads?: string;
	};
}

/** One round of a lab: its variant and the round's number in it. */
type LabRoundRef = Pick<LabRound, "variant" | "round">;

/** The Experiments screen at an experiment. */
const experimentPlaceOf = (id: string): LabPlace => ({
	lab: "",
	experiment: id,
});

export const isLabPlace = (address: PageAddress): address is LabPlace =>
	"lab" in address;

export interface PageState {
	shown?: PageAddress;
	marks: Record<string, GraphMark>;
	/** The newest Activity row read: a row at or before it is stale (a re-read, a late answer) and does nothing. */
	lastSeq?: number;
	/** The graphs whose `new` mark the human has seen: a later `new` for them is no mark (D40 (6), v4-F4). */
	newSeen: Record<string, true>;
	/** The experiments with the human (a stop due, waiting, budget reached): each marks the Experiments entry, shown or not, until a later row of it lifts it (experiments#D21). */
	experimentsNeedingHuman?: Record<string, true>;
}

/** Whether the sidebar's Experiments entry is marked: an experiment with the human (experiments#D21). */
export const isExperimentsMarked = (page: PageState): boolean =>
	Object.keys(page.experimentsNeedingHuman ?? {}).length > 0;

/** The experiments with the human after one row of an experiment says whether it is. */
function needingHumanAfter(
	page: PageState,
	change: ExperimentAct,
): Record<string, true> {
	const { [change.id]: _lifted, ...others } =
		page.experimentsNeedingHuman ?? {};
	return change.needsHuman ? { ...others, [change.id]: true } : others;
}

/** The place a row names: its experiment, the open one for a lab made for it, its lab, or its graph and run. */
export function placeOf(row: ActivityRow): PageAddress | undefined {
	const experiment = row.experiment?.id ?? row.openExperiment;
	if (experiment !== undefined) return experimentPlaceOf(experiment);
	if (row.lab !== undefined) return { lab: row.lab };
	return row.graphId === undefined
		? undefined
		: { graphId: row.graphId, run: row.run };
}

/** A row's marks on the page: its graph's, or an experiment with the human (experiments#D21). */
function marked(page: PageState, row: ActivityRow): PageState {
	const read = { ...page, lastSeq: row.seq };
	if (row.experiment !== undefined)
		return {
			...read,
			experimentsNeedingHuman: needingHumanAfter(page, row.experiment),
		};
	if (row.graphId === undefined || row.mark === undefined) return read;
	// A row's mark is the graph's whole mark now, its writer having kept the strongest (D4): shown as it comes (v4-F14).
	const { [row.graphId]: _was, ...marks } = page.marks;
	const mark =
		row.mark === "new" && page.newSeen[row.graphId] ? null : row.mark;
	return seen({
		...read,
		marks: mark === null ? marks : { ...marks, [row.graphId]: mark },
	});
}

/** A graph shown loses its `new` mark (see-graph#D40 (6)). */
function seen(page: PageState): PageState {
	const { shown } = page;
	if (!shown || isLabPlace(shown) || page.marks[shown.graphId] !== "new")
		return page;
	const { [shown.graphId]: _new, ...marks } = page.marks;
	return {
		...page,
		marks,
		newSeen: { ...page.newSeen, [shown.graphId]: true },
	};
}

/** The human goes to a place, or a page with none lands on one. */
const show = (page: PageState, place: PageAddress): PageState =>
	seen({ ...page, shown: place });

/** One row read live. One no newer than the last read is stale and changes nothing; an empty page lands on the first act. */
function read(page: PageState, row: ActivityRow): PageState {
	if (page.lastSeq !== undefined && row.seq <= page.lastSeq) return page;
	const place = row.act ? placeOf(row) : undefined;
	const next = marked(page, row);
	return page.shown || !place ? next : show(next, place);
}

/**
 * The rows from before the page opened: their marks, then a page with no place yet lands on the newest act (v2-F16). A
 * page that opened at an address (a reload) stays there.
 */
function catchUp(page: PageState, rows: ActivityRow[]): PageState {
	const next = rows.reduce(marked, page);
	const place = newestActOf(rows);
	return page.shown || !place
		? next
		: show(next, placeOf(place) as PageAddress);
}

/** Where the agent is: the newest act that names a place. */
export const newestActOf = (rows: ActivityRow[]): ActivityRow | undefined =>
	rows.findLast((row) => row.act && placeOf(row) !== undefined);

export const Attention = { show, read, catchUp };
/** Activity's keys: open the line, go to the newest act (experience-fixes#D14, v2-F3). */
export const ACTIVITY_KEY = "a";
export const NEWEST_ACT_KEY = "n";
