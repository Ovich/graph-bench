// What one Activity row does to the page, pure: it marks a graph. It never changes the place
// shown (the human, 2026-12-14): a page opened with no place lands once, on the newest place (the shell's landing,
// G-1: the newest run, or the agent's last act when newer); after that only the human moves it.
import type { ActivityMark, ActivityRow } from "@graph-bench/contracts";

/** Where the page is: the Runs page, with a run of it or a graph named or not, the Experiments screen (call-labs#D26), or Agent feedback. */
export type PageAddress = RunsAddress | GraphPlace | LabPlace | FeedbackPlace;

/** The notes agents left about graph-bench itself: of no run and no experiment. */
export interface FeedbackPlace {
	feedback: true;
}

/** The Runs page, nothing of it named. */
export interface RunsAddress {
	runs: true;
}

/** A graph and, when one is picked, a run of it and a model call of the run (calls#D21). */
export interface GraphPlace {
	graphId: string;
	run?: string;
	/** A model call's address part, `0002`. */
	call?: string;
	/** The run itself is what is opened: its input, its output, how it went. */
	pane?: "run";
	/** State opened from a Client `change` row: the state write it points at, and the row to go back to (one-design#D13). */
	fromClient?: FromClient;
}

/** What a Client `change` row says to State: its channel, the step it was written at, and the row's number in Client's OUT. */
export interface FromClient {
	channel: string;
	step: number;
	row: number;
}

/** The Experiments screen (node-replay#D8: empty while experiments are rebuilt); `lab`, the lab an address named, `""` none. */
export interface LabPlace {
	lab: string;
}

export const isLabPlace = (address: PageAddress): address is LabPlace =>
	"lab" in address;

export const isFeedbackPlace = (
	address: PageAddress,
): address is FeedbackPlace => "feedback" in address;

/** A place of its own, off the Runs page: no run, no time and no tool is asked for there. */
export const isOffRuns = (
	address: PageAddress,
): address is LabPlace | FeedbackPlace =>
	isLabPlace(address) || isFeedbackPlace(address);

export const isGraphPlace = (address: PageAddress): address is GraphPlace =>
	"graphId" in address;

export interface PageState {
	shown?: PageAddress;
	marks: Record<string, ActivityMark>;
	/** The newest Activity row read: a row at or before it is stale (a re-read, a late answer) and does nothing. */
	lastSeq?: number;
	/** The graphs whose `new` mark the human has seen: a later `new` for them is no mark (D40 (6), v4-F4). */
	newSeen: Record<string, true>;
}

/** The place a row names: its lab, or its graph and run. */
export function placeOf(
	row: Pick<ActivityRow, "graphId" | "run" | "lab">,
): PageAddress | undefined {
	if (row.lab !== undefined) return { lab: row.lab };
	return row.graphId === undefined
		? undefined
		: { graphId: row.graphId, run: row.run };
}

/** A row's marks on the page: its graph's. */
function marked(page: PageState, row: ActivityRow): PageState {
	const read = { ...page, lastSeq: row.seq };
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
	if (!shown || !isGraphPlace(shown) || page.marks[shown.graphId] !== "new")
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

/** The rows from before the page opened: their marks. Where a page with no place lands is the shell's (G-1). */
function catchUp(page: PageState, rows: ActivityRow[]): PageState {
	return rows.reduce(marked, page);
}

/** Where the agent is: the newest act that names a place. */
export const newestActOf = (rows: ActivityRow[]): ActivityRow | undefined =>
	rows.findLast((row) => row.act && placeOf(row) !== undefined);

export const Attention = { show, read, catchUp };
/** Activity's keys: open the line, go to the newest act (experience-fixes#D14, v2-F3). */
export const ACTIVITY_KEY = "a";
export const NEWEST_ACT_KEY = "n";
