// Following and marks (see-graph#D4, #D28; PD §3.7): what one Activity row does to the page, pure.
import type { ActivityRow, GraphMark } from "@graph-bench/contracts";

/** Where the page is: a graph and, when one is picked, a run of it and a model call of the run (calls#D21). */
export interface PageAddress {
	graphId: string;
	run?: string;
	/** A model call's address part, `0002`. */
	call?: string;
}

export interface PageState {
	/** Following the bench's own acts, or paused by the person (a click, a key, a scroll). */
	following: boolean;
	shown?: PageAddress;
	marks: Record<string, GraphMark>;
	/** The newest act read, where `f` goes. */
	lastAct?: PageAddress;
	/** The graphs whose `new` mark the person has seen: a later `new` for them is no mark (D40 (6), v4-F4). */
	newSeen: Record<string, true>;
}

interface AttentionOutcome {
	goTo?: PageAddress;
	mark?: { graphId: string; mark: GraphMark | null };
}

/** A lab's acts name it `lab:<name>` as their graph (call-labs#D15). */
const LAB_ACT_PREFIX = "lab:";

/** An act moves a following page to its graph and run; an event, or any row on a paused page, only marks. */
function on(event: ActivityRow, page: PageState): AttentionOutcome {
	if (event.graphId === undefined) return {};
	const graphId = event.graphId;
	const goTo =
		event.act && page.following ? { graphId, run: event.run } : undefined;
	// A lab's act (`lab`, `resend`) on a paused page marks the Experiments entry (call-labs D35 (5)).
	if (event.act && !page.following && graphId.startsWith(LAB_ACT_PREFIX))
		return { mark: { graphId, mark: "new" } };
	if (event.mark === undefined) return goTo ? { goTo } : {};
	// A row's mark is the graph's whole mark now, its writer having kept the strongest (D4): shown as it comes (v4-F14).
	const mark =
		event.mark === "new" && page.newSeen[graphId] ? null : event.mark;
	return { ...(goTo ? { goTo } : {}), mark: { graphId, mark } };
}

/** The page after an outcome; a graph shown loses its `new` mark (see-graph#D40 (6)). */
function apply(page: PageState, outcome: AttentionOutcome): PageState {
	const marks = { ...page.marks };
	if (outcome.mark) {
		if (outcome.mark.mark === null) delete marks[outcome.mark.graphId];
		else marks[outcome.mark.graphId] = outcome.mark.mark;
	}
	const shown = outcome.goTo ?? page.shown;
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

/** One row read live: its outcome applied, and the newest act kept for `f`. */
function read(page: PageState, row: ActivityRow): PageState {
	const read = Attention.apply(page, on(row, page));
	return row.act && row.graphId
		? { ...read, lastAct: { graphId: row.graphId, run: row.run } }
		: read;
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

/** A key the person presses: `f` follows again, to the newest act; any other key pauses, in a field or not (D4, v2-F21). */
/** Where a key was pressed: on the page, or typed into a field (an input, the run picker) (c1-F16). */
type KeyPlace = "page" | "field";

function key(page: PageState, pressed: string, place: KeyPlace): PageState {
	if (pressed === FOLLOW_KEY && place === "page")
		return apply(
			{ ...page, following: true },
			page.lastAct ? { goTo: page.lastAct } : {},
		);
	return page.following ? { ...page, following: false } : page;
}

const FOLLOW_KEY = "f";

export const Attention = { on, apply, read, catchUp, key };
