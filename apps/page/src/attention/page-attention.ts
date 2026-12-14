// Following and marks (see-graph#D4, #D28; PD §3.7): what one Activity row does to the page, pure.
import type { ActivityRow, GraphMark, LabRound } from "@graph-bench/contracts";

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

/** The Experiments screen: a lab, `""` with none picked, or an experiment, `exp:<n>` (experiments#D24), and the round the person opened (v2-F11). */
export interface LabPlace {
	lab: string;
	experiment?: string;
	round?: LabRoundRef;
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
	/** The graphs whose `new` mark the person has seen: a later `new` for them is no mark (D40 (6), v4-F4). */
	newSeen: Record<string, true>;
	/** The experiments with the person (a stop due, waiting, budget reached): each marks the Experiments entry, shown or not, until a later row of it lifts it (experiments#D21). */
	experimentsWithYou?: Record<string, true>;
}

interface AttentionOutcome {
	goTo?: PageAddress;
	mark?: { graphId: string; mark: GraphMark | null };
	withYou?: { experimentId: string; withYou: boolean };
}

/** Whether the sidebar's Experiments entry is marked: an experiment with the person (experiments#D21). */
export const isExperimentsMarked = (page: PageState): boolean =>
	Object.keys(page.experimentsWithYou ?? {}).length > 0;

/** The experiments with the person after one row of an experiment says whether it is. */
function withYouAfter(
	page: PageState,
	change: NonNullable<AttentionOutcome["withYou"]>,
): Record<string, true> {
	const { [change.experimentId]: _lifted, ...others } =
		page.experimentsWithYou ?? {};
	return change.withYou ? { ...others, [change.experimentId]: true } : others;
}

/** The place an act names: its lab, or its graph and run. */
function actPlaceOf(row: ActivityRow): PageAddress | undefined {
	if (row.experiment !== undefined) return experimentPlaceOf(row.experiment.id);
	if (row.lab !== undefined)
		return row.openExperiment
			? experimentPlaceOf(row.openExperiment)
			: { lab: row.lab };
	return row.graphId === undefined
		? undefined
		: { graphId: row.graphId, run: row.run };
}

/** An act moves the page to its graph and run, or its lab; an event only marks. */
function on(event: ActivityRow, page: PageState): AttentionOutcome {
	// An experiment's act moves the page to it; a stop or "with you" marks the Experiments entry (experiments#D21).
	if (event.experiment !== undefined) {
		const withYou = {
			experimentId: event.experiment.id,
			withYou: event.experiment.withYou,
		};
		// already there, the person keeps the idea they opened
		const there =
			page.shown &&
			isLabPlace(page.shown) &&
			page.shown.experiment === event.experiment.id;
		return event.act && !there
			? { goTo: experimentPlaceOf(event.experiment.id), withYou }
			: { withYou };
	}
	if (event.lab !== undefined && event.act) {
		// a lab made while an experiment is open is made for it: the page stays on an experiment, or goes to the open one
		const onExperiment =
			page.shown && isLabPlace(page.shown) && page.shown.experiment;
		return event.openExperiment && onExperiment
			? {}
			: { goTo: actPlaceOf(event) };
	}
	if (event.graphId === undefined) return {};
	const graphId = event.graphId;
	// already on that run, the person keeps the call they opened
	const there =
		page.shown &&
		!isLabPlace(page.shown) &&
		page.shown.graphId === graphId &&
		page.shown.run === event.run;
	const goTo = event.act && !there ? { graphId, run: event.run } : undefined;
	if (event.mark === undefined) return goTo ? { goTo } : {};
	// A row's mark is the graph's whole mark now, its writer having kept the strongest (D4): shown as it comes (v4-F14).
	const mark =
		event.mark === "new" && page.newSeen[graphId] ? null : event.mark;
	return { ...(goTo ? { goTo } : {}), mark: { graphId, mark } };
}

/** The page after an outcome; a graph shown loses its `new` mark (see-graph#D40 (6)). */
function apply(state: PageState, outcome: AttentionOutcome): PageState {
	const page = outcome.withYou
		? { ...state, experimentsWithYou: withYouAfter(state, outcome.withYou) }
		: state;
	const marks = { ...page.marks };
	if (outcome.mark) {
		if (outcome.mark.mark === null) delete marks[outcome.mark.graphId];
		else marks[outcome.mark.graphId] = outcome.mark.mark;
	}
	const shown = outcome.goTo ?? page.shown;
	if (shown && isLabPlace(shown)) return { ...page, shown, marks };
	if (!shown || marks[shown.graphId] !== "new")
		return { ...page, shown, marks };
	delete marks[shown.graphId];
	return {
		...page,
		shown,
		marks,
		newSeen: { ...page.newSeen, [shown.graphId]: true },
	};
}

/** One row read live: its outcome applied. A row no newer than the last read is stale and changes nothing. */
function read(page: PageState, row: ActivityRow): PageState {
	if (page.lastSeq !== undefined && row.seq <= page.lastSeq) return page;
	return { ...Attention.apply(page, on(row, page)), lastSeq: row.seq };
}

/**
 * The rows from before the page opened: they mark, never move it, one by one; then a page with no place yet lands on
 * the newest act (v2-F16). A page that opened at an address (a reload) stays there until a new act moves it.
 */
function catchUp(page: PageState, rows: ActivityRow[]): PageState {
	let state = page;
	let newest: PageAddress | undefined;
	for (const row of rows) {
		const place = row.act ? actPlaceOf(row) : undefined;
		if (place) newest = place;
		const { goTo: _held, ...marking } = on(row, state);
		state = {
			...Attention.apply(state, marking),
			lastSeq: row.seq,
		};
	}
	return !page.shown && newest ? apply(state, { goTo: newest }) : state;
}

export const Attention = { on, apply, read, catchUp };
/** Activity's key opens the line (experience-fixes#D14, v2-F3). */
export const ACTIVITY_KEY = "a";
