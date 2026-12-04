// Following and marks (see-graph#D4, #D28; PD §3.7): what one Activity row does to the page, pure.
import type { ActivityRow, GraphMark } from "@graph-bench/contracts";

/** Where the page is: a graph and, when one is picked, a run of it. */
export interface PageAddress {
	graphId: string;
	run?: string;
}

export interface PageState {
	/** Following the bench's own acts, or paused by the person (a click, a key, a scroll). */
	following: boolean;
	shown?: PageAddress;
	marks: Record<string, GraphMark>;
	/** The newest act read, where `f` goes. */
	lastAct?: PageAddress;
}

export interface AttentionOutcome {
	goTo?: PageAddress;
	mark?: { graphId: string; mark: GraphMark | null };
}

/** Strongest first: a graph shows one mark, the strongest (see-graph#D4). */
const MARK_STRENGTH: Record<GraphMark, number> = {
	down: 4,
	interrupted: 3,
	running: 2,
	new: 1,
};

/** The mark a graph keeps: a clear (null) clears; else the stronger of what it had and what came. */
export function strongerMark(
	held: GraphMark | undefined,
	came: GraphMark | null,
): GraphMark | null {
	if (came === null) return null;
	if (held === undefined) return came;
	return MARK_STRENGTH[came] >= MARK_STRENGTH[held] ? came : held;
}

/** An act moves a following page to its graph and run; an event, or any row on a paused page, only marks. */
function on(event: ActivityRow, page: PageState): AttentionOutcome {
	if (event.graphId === undefined) return {};
	const graphId = event.graphId;
	const goTo =
		event.act && page.following ? { graphId, run: event.run } : undefined;
	if (event.mark === undefined) return goTo ? { goTo } : {};
	const mark = strongerMark(page.marks[graphId], event.mark);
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
	if (shown && marks[shown.graphId] === "new") delete marks[shown.graphId];
	return { ...page, shown, marks };
}

/** One row read live: its outcome applied, and the newest act kept for `f`. */
function read(page: PageState, row: ActivityRow): PageState {
	const read = Attention.apply(page, on(row, page));
	return row.act && row.graphId
		? { ...read, lastAct: { graphId: row.graphId, run: row.run } }
		: read;
}

/** The rows from before the page opened: they mark, never move it, one by one; then a following page lands on the newest act (v2-F16). */
function catchUp(
	page: PageState,
	rows: ActivityRow[],
	/** Per graph, the newest seq whose `new` mark the person already saw: not raised again (v2-F15). */
	newSeenUpTo: Record<string, number> = {},
): PageState {
	let state = page;
	for (const row of rows) {
		if (
			row.mark === "new" &&
			row.graphId &&
			row.seq <= (newSeenUpTo[row.graphId] ?? 0)
		)
			continue;
		const marked = read({ ...state, following: false }, row);
		state = { ...marked, following: page.following };
	}
	return state.following && state.lastAct
		? apply(state, { goTo: state.lastAct })
		: state;
}

/** A key the person presses: `f` follows again, to the newest act; any other key pauses, in a field or not (D4, v2-F21). */
/** Where a key was pressed: on the page, or typed into a field (an input, the run picker) (c1-F16). */
export type KeyPlace = "page" | "field";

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
