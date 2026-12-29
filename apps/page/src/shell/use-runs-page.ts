// The Runs page's own place: which runs are asked for, what the shown view read of them, and the ways it moves. A run
// named from elsewhere is found in its time first; one that is no more is said, and the page stays.
import {
	idSaidOf,
	isReplayName,
	type RangeAnswer,
	type RangeRun,
	type RunStatus,
} from "@graph-bench/contracts";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
	type GraphPlace,
	isGraphPlace,
	isLabPlace,
	type PageAddress,
} from "../attention";
import { runOfAddress } from "../lib/run-address";
import {
	type AskedRange,
	boundsOf,
	holderOf,
	isGoingOn,
	isIn,
	isOverDays,
	lastMinutes,
	type RunsPlace,
	rangeReaching,
	type SeenPlace,
	useNextOf,
	useRange,
	useRangeBounds,
} from "../runs";
import type { RunsAsked } from "./history-place";
import { askedHolding, locateRun, locateThread } from "./locate-run";
import type { PageTool } from "./page-tools";

const NONE: ReadonlySet<string> = new Set();

/** Where a run is read by opening it or a call of it; the other views show the run they are at. */
const LISTS: ReadonlySet<PageTool> = new Set(["calls", "cost", "cache"]);

const isKeptBy = (run: RangeRun, { graphs, thread }: RunsAsked): boolean =>
	(graphs.length === 0 ||
		graphs.includes(run.graphId) ||
		run.nested.some(({ graphId }) => graphs.includes(graphId))) &&
	(!thread || thread === run.threadId);

export function useRunsPage(page: {
	shown?: PageAddress;
	show: (address: PageAddress) => void;
	tool: PageTool;
	askedAtLoad?: RunsAsked;
	liveSeq: number;
	/** When the bench last answered. */
	answeredAt?: number;
	/** What a named run could not be shown for, to say at the foot. */
	onProblem: (words: string, isLeft: boolean) => void;
	runPane: (run: { graphId: string; name: string }) => ReactNode;
}) {
	const { shown, show, tool, liveSeq } = page;
	const [asked, setAsked] = useState<RunsAsked>(
		() => page.askedAtLoad ?? { range: lastMinutes(), graphs: [] },
	);
	/** The filter's text, of the view it was typed in. */
	const [typed, setTyped] = useState({
		tool,
		text: page.askedAtLoad?.filter ?? "",
	});
	const filter = typed.tool === tool ? typed.text : "";
	/** Each view's own, kept while another is shown. */
	const [orders, setOrders] = useState<Partial<Record<PageTool, string>>>({
		[tool]: page.askedAtLoad?.order,
	});
	const order = orders[tool];
	const orderBy = (order: string | undefined, inTool: PageTool = tool) =>
		setOrders((held) => ({ ...held, [inTool]: order }));
	const [arrival, setArrival] = useState(0);
	const [toNewest, setToNewest] = useState(0);
	const seen = useRef<SeenPlace>(undefined);
	const seenNew = useRef(new Set<string>());
	const moving = useRangeBounds(asked.range);
	const isShown = shown !== undefined && !isLabPlace(shown);
	const at =
		shown && isGraphPlace(shown) && shown.run
			? (shown as GraphPlace & { run: string })
			: undefined;
	/** A replay is shown alone: the runs asked for are left as they were, for when the page is back at them. */
	const replay = at && isReplayName(at.run) ? at.run : undefined;
	// the last minutes go on, but not past the run opened: it stays while it is read
	const isMinutes = "lastMinutes" in asked.range;
	const openedAt = useRef<string>(undefined);
	const isRead = at && (at.call || at.pane || !LISTS.has(tool));
	const began = isMinutes ? openedAt.current : undefined;
	const isPast = began !== undefined && began < moving.from;
	const bounds = isRead && isPast ? { ...moving, from: began } : moving;
	const isLeft = !!at && !isRead && isPast;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once it is left.
	useEffect(() => {
		if (isLeft) show({ runs: true });
	}, [isLeft]);
	const query: AskedRange = {
		...bounds,
		...(isMinutes && { underWay: true }),
		...(asked.graphs.length > 0 && { graph: asked.graphs }),
		...(asked.thread && { thread: asked.thread }),
		...(replay && { replay }),
	};
	const range = useRange(
		tool,
		isShown ? query : undefined,
		// over and done: nothing of it moves
		replay ? 0 : liveSeq,
		page.answeredAt,
	);
	const answer = range.answer as RangeAnswer<unknown> | undefined;
	openedAt.current =
		at && answer
			? holderOf(answer.runs, at.graphId, at.run)?.startedAt
			: undefined;
	/** Every thread shown so far: with one alone in view, it is said as it was among the others. */
	const threads = useRef(new Set<string>());
	for (const { threadId } of answer?.runs ?? []) threads.current.add(threadId);

	/** A later move of the person's, or another place named, ends the finding of the one before. */
	const finding = useRef(0);
	const latest = useRef({ asked, page });
	latest.current = { asked, page };

	/** `next.filter` is the filter there, in `inTool`: none, and nothing hides what is gone to. */
	const arrive = (
		address: PageAddress,
		next: RunsAsked,
		inTool: PageTool = tool,
	) => {
		finding.current++;
		setAsked(next);
		setTyped({ tool: inTool, text: next.filter ?? "" });
		show(address);
		setArrival((count) => count + 1);
	};

	/** Opens a run or a call named from elsewhere, in its time; `isFound` false: nothing has it, and the page stayed. */
	const goToRun = async (
		place: GraphPlace & { run: string },
		by: RunsAsked = latest.current.asked,
	): Promise<boolean> => {
		if (
			isReplayName(place.run) ||
			(answer && holderOf(answer.runs, place.graphId, place.run))
		) {
			arrive(place, by);
			return true;
		}
		const found = ++finding.current;
		const thread = /^thread:(.+)$/.exec(place.run)?.[1];
		const located = thread
			? await locateThread(place.graphId, thread)
			: await locateRun(place);
		if (found !== finding.current) return true;
		if ("problem" in located) {
			latest.current.page.onProblem(located.problem, false);
			return false;
		}
		if ("asked" in located) arrive({ runs: true }, located.asked);
		else
			arrive(
				place,
				askedHolding(by, place.graphId, located.holder, new Date()),
			);
		return true;
	};

	// A run in the address that no run read holds: started in another time than is asked for (a link kept, a day gone by),
	// or removed since. Asked once for each.
	const lookedFor = useRef<string>(undefined);
	const isHeld =
		!at || replay || !answer || !!holderOf(answer.runs, at.graphId, at.run);
	const missing =
		isHeld || !at
			? undefined
			: `${at.graphId}/${at.run} ${JSON.stringify(query)}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: once for each run not held, whatever else is drawn again.
	useEffect(() => {
		if (!missing || !at) {
			lookedFor.current = undefined;
			return;
		}
		if (lookedFor.current === missing) return;
		lookedFor.current = missing;
		const found = ++finding.current;
		void locateRun(at).then((located) => {
			if (found !== finding.current) return;
			if ("problem" in located) {
				latest.current.page.onProblem(located.problem, located.isGone);
				if (located.isGone) latest.current.page.show({ runs: true });
				return;
			}
			setAsked((held) =>
				askedHolding(held, at.graphId, located.holder, new Date()),
			);
		});
	}, [missing]);

	/** The person asks for other runs: the list stays where it is as far as they hold it, and so does what is opened. */
	const ask = (next: RunsAsked) => {
		finding.current++;
		const nextBounds = boundsOf(next.range, new Date());
		const stays = (run: RangeRun | undefined) =>
			!run || (isIn(run.startedAt, nextBounds) && isKeptBy(run, next));
		const held = answer?.runs ?? [];
		if (at && !stays(holderOf(held, at.graphId, at.run))) show({ runs: true });
		// a graph drawn is drawn still, of other runs
		else if (shown && isGraphPlace(shown) && !at && tool !== "graph")
			show({ runs: true });
		if (seen.current && !isIn(seen.current.startedAt, nextBounds))
			seen.current = undefined;
		setAsked(next);
	};

	/** `n`, and the list's `3 new runs ↓`: its end; the time that reaches the newest run when none of what is shown can hold it. */
	const goToNewest = (startedAt: string | undefined) => {
		finding.current++;
		seen.current = undefined;
		const now = new Date();
		if (startedAt && !isIn(startedAt, bounds)) {
			setAsked({
				range: rangeReaching(startedAt, asked.range, now),
				graphs: [],
			});
		}
		show({ runs: true });
		setToNewest((count) => count + 1);
	};

	const parts = {
		...(answer?.earlier && { earlier: answer.earlier }),
		readsEarlier: range.readsEarlier ?? false,
		readEarlier: range.readEarlier,
	};
	const keysOf = (statuses: RunStatus[]) =>
		(answer?.runs ?? [])
			.filter(({ status }) => statuses.includes(status))
			.map(({ address }) => address);
	const openedRun = at && `${at.graphId}/${at.run}`;
	const openRun = (address: string) => {
		const { graphId, name } = runOfAddress(address);
		arrive({ graphId, run: name, pane: "run" }, asked);
	};
	const failed = useNextOf(
		parts,
		keysOf(["error", "timeout"]),
		answer?.totals.failed ?? 0,
		openedRun,
		openRun,
	);
	const waiting = useNextOf(
		parts,
		keysOf(["interrupted"]),
		answer?.totals.waiting ?? 0,
		openedRun,
		openRun,
	);
	/** The next failed run, or waiting one, after the one opened; around to the first. */
	const goToNext = (which: "failed" | "waiting") =>
		(which === "failed" ? failed : waiting).toNext();

	const place: RunsPlace = {
		...(at && {
			at: {
				graphId: at.graphId,
				run: at.run,
				...(at.call && { call: at.call }),
				...(at.pane && { pane: at.pane }),
			},
		}),
		arrival,
		toNewest,
		seen,
		arrived: (isGoingOn(asked.range) && range.arrived) || NONE,
		seenNew: seenNew.current,
		showsDays: isOverDays(bounds),
		...(asked.thread && { thread: asked.thread }),
		threadWord: (threadId) => idSaidOf(threadId, [...threads.current]),
		filter,
		onFilter: (text) => setTyped({ tool, text }),
		...(order && { order }),
		onOrder: orderBy,
		...parts,
		onRun: ({ graphId, name }) => {
			finding.current++;
			show({ graphId, run: name });
		},
		onGoTo: (to) => arrive(to, asked),
		onOpenRun: (run) => {
			finding.current++;
			if (run) show({ graphId: run.graphId, run: run.name, pane: "run" });
			else if (at) show({ graphId: at.graphId, run: at.run });
		},
		onThread: (thread) => {
			const { thread: _, ...rest } = asked;
			ask(thread ? { ...rest, thread } : rest);
		},
		runPane: page.runPane,
	};
	return {
		asked,
		filter,
		order,
		orderBy,
		at,
		replay,
		range,
		answer,
		place,
		seen,
		ask,
		arrive,
		goToRun,
		goToNewest,
		goToNext,
	};
}
