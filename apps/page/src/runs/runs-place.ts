// What every view of the Runs page is given by the page's frame: where the person is, what is asked of the range, and
// the ways to move.
import type { RangeRun } from "@graph-bench/contracts";
import type { ReactNode, RefObject } from "react";

/** Where a list was, for it and for the view after it. */
export interface SeenPlace {
	address: string;
	startedAt: string;
	/** How far under the run's divider, in the view it was seen in. */
	offset: number;
	view: string;
	atEnd: boolean;
	/** The arrival the list had gone to. */
	arrival?: number;
}

export interface RunsPlace {
	/** What the address names: a run, one of its calls, or the run itself opened. */
	at?: { graphId: string; run: string; call?: string; pane?: "run" };
	/** Another number each time the person is brought to `at` from elsewhere: the list then stands there. */
	arrival: number;
	/** Another number each time the newest is asked for. */
	toNewest: number;
	seen: RefObject<SeenPlace | undefined>;
	/** The runs that came with a live read, and those of them the person has had in view. */
	arrived: ReadonlySet<string>;
	seenNew: Set<string>;
	/** The range is longer than a day: a run says its day. */
	showsDays: boolean;
	/** The one thread shown. */
	thread?: string;
	/** A thread's id, as short as tells it from every one shown so far. */
	threadWord: (threadId: string) => string;
	/** What is typed in the filter of the view shown. */
	filter: string;
	onFilter: (filter: string) => void;
	/** The order asked for of the view shown; none, its first. */
	order?: string;
	onOrder: (order: string | undefined) => void;
	/** Runs of the range not read yet, all before those that are. */
	earlier?: { runs: number; before: string };
	/** That part is being read. */
	readsEarlier?: boolean;
	readEarlier?: () => void;
	/** The address names this run, and nothing of it. */
	onRun: (run: Pick<RangeRun, "graphId" | "name">) => void;
	/** The list goes to this run, or to its call, in whatever part of the range it is. */
	onGoTo: (to: { graphId: string; run: string; call?: string }) => void;
	/** Opens a run in the pane; none closes it. */
	onOpenRun: (run: Pick<RangeRun, "graphId" | "name"> | undefined) => void;
	onThread: (threadId: string | undefined) => void;
	/** What the pane shows of a run. */
	runPane: (run: Pick<RangeRun, "graphId" | "name">) => ReactNode;
}
