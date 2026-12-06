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
export type LabRoundRef = Pick<LabRound, "variant" | "round">;

/** The Experiments screen at an experiment. */
const experimentPlaceOf = (id: string): LabPlace => ({
	lab: "",
	experiment: id,
});

export const isLabPlace = (address: PageAddress): address is LabPlace =>
	"lab" in address;

export interface PageState {
	/** Following the bench's own acts, or paused by the person (a click, a key, a scroll). */
	following: boolean;
	shown?: PageAddress;
	marks: Record<string, GraphMark>;
	/** The newest act read, where `f` goes. */
	lastAct?: PageAddress;
	/** The graphs whose `new` mark the person has seen: a later `new` for them is no mark (D40 (6), v4-F4). */
	newSeen: Record<string, true>;
	/** A lab acted on while the page was paused: the Experiments entry is marked until it is shown (call-labs D35 (5)). */
	labsMarked?: true;
	/** The experiments with the person (a stop due, waiting, budget reached): each marks the Experiments entry, shown or not, until a later row of it lifts it (experiments#D21). */
	experimentsWithYou?: Record<string, true>;
}

interface AttentionOutcome {
	goTo?: PageAddress;
	mark?: { graphId: string; mark: GraphMark | null };
	markLabs?: true;
	withYou?: { experimentId: string; withYou: boolean };
}

/** Whether the sidebar's Experiments entry is marked: a lab acted on unseen, or an experiment with the person (experiments#D21). */
export const isExperimentsMarked = (page: PageState): boolean =>
	page.labsMarked === true ||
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
	if (row.lab !== undefined) return { lab: row.lab };
	return row.graphId === undefined
		? undefined
		: { graphId: row.graphId, run: row.run };
}

/** An act moves a following page to its graph and run, or its lab; an event, or any row on a paused page, only marks. */
function on(event: ActivityRow, page: PageState): AttentionOutcome {
	// An experiment's act moves a following page to it; a stop or "with you" marks the Experiments entry (experiments#D21).
	if (event.experiment !== undefined) {
		const withYou = {
			experimentId: event.experiment.id,
			withYou: event.experiment.withYou,
		};
		if (event.act && page.following)
			return { goTo: experimentPlaceOf(event.experiment.id), withYou };
		return event.act ? { markLabs: true, withYou } : { withYou };
	}
	// A lab's act (`lab`, `resend`) on a paused page marks the Experiments entry (call-labs D35 (5)).
	if (event.lab !== undefined && event.act)
		return page.following ? { goTo: { lab: event.lab } } : { markLabs: true };
	if (event.graphId === undefined) return {};
	const graphId = event.graphId;
	const goTo =
		event.act && page.following ? { graphId, run: event.run } : undefined;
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
	if (shown && isLabPlace(shown)) {
		const { labsMarked: _seen, ...unmarked } = page;
		return { ...unmarked, shown, marks };
	}
	const labsMarked = outcome.markLabs ?? page.labsMarked;
	const marked = labsMarked ? { ...page, labsMarked } : page;
	if (!shown || marks[shown.graphId] !== "new")
		return { ...marked, shown, marks };
	delete marks[shown.graphId];
	return {
		...marked,
		shown,
		marks,
		newSeen: { ...page.newSeen, [shown.graphId]: true },
	};
}

/** One row read live: its outcome applied, and the newest act kept for `f`. */
function read(page: PageState, row: ActivityRow): PageState {
	const read = Attention.apply(page, on(row, page));
	const lastAct = row.act ? actPlaceOf(row) : undefined;
	return lastAct ? { ...read, lastAct } : read;
}

/** The rows from before the page opened: they mark, never move it, one by one; then a following page lands on the newest act (v2-F16). */
function catchUp(page: PageState, rows: ActivityRow[]): PageState {
	let state = page;
	for (const row of rows) {
		const marked = read({ ...state, following: false }, row);
		state = { ...marked, following: page.following };
	}
	return state.following && state.lastAct
		? apply(state, { goTo: state.lastAct })
		: state;
}

/** A key the person presses: `f` follows again, to the newest act; `a` (Activity) keeps it; any other key pauses, in a field or not (D4, v2-F21). */
/** Where a key was pressed: on the page, or typed into a field (an input, the run picker) (c1-F16). */
type KeyPlace = "page" | "field";

function key(page: PageState, pressed: string, place: KeyPlace): PageState {
	if (pressed === FOLLOW_KEY && place === "page")
		return apply(
			{ ...page, following: true },
			page.lastAct ? { goTo: page.lastAct } : {},
		);
	if (pressed === ACTIVITY_KEY && place === "page") return page;
	return page.following ? { ...page, following: false } : page;
}

const FOLLOW_KEY = "f";
/** Activity's key keeps following, as its toggle's click does (experience-fixes#D14, v2-F3). */
export const ACTIVITY_KEY = "a";

export const Attention = { on, apply, read, catchUp, key };
