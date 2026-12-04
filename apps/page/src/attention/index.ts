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

export const Attention = { on, apply };
