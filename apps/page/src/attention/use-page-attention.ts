// The page's attention (see-graph#D4, #D28): new Activity rows through `Attention`; the place is the human's.
import type { ActivityRow } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { ACTIVITY_READ_SPACING_MS, ActivityFeed } from "./activity-feed";
import { Attention, type PageAddress, type PageState } from "./page-attention";

/** Where the page remembers the graphs whose `new` mark the human saw (the browser's, as the theme is; v2-F15). */
const NEW_SEEN_KEY = "graph-bench.new-seen";
const storedNewSeen = (): Record<string, true> => {
	try {
		return JSON.parse(localStorage.getItem(NEW_SEEN_KEY) ?? "{}") as Record<
			string,
			true
		>;
	} catch {
		return {};
	}
};
/** The Activity rows the page keeps for its line. */
const ROWS_KEPT = 200;

interface PageAttention {
	page: PageState;
	rows: ActivityRow[];
	show: (address: PageAddress) => void;
}

async function activityPageAfter(since: number): Promise<ActivityRow[]> {
	const response = await fetch(`/api/activity?since=${since}`);
	return response.ok ? ((await response.json()) as ActivityRow[]) : [];
}

/**
 * `addressAtLoad`: the place the URL's hash names as the page loads (a reload). The page opens there, never on the
 * newest act over the hash (experience-fixes#D16, v2-F14).
 */
export function usePageAttention(
	liveSeq: number,
	/** Where a page with no place opens, from the rows read (the newest place, G-1); undefined while not known. */
	landingOf: (rows: ActivityRow[]) => PageAddress | undefined,
	addressAtLoad?: PageAddress,
): PageAttention {
	const [page, setPage] = useState<PageState>(() => {
		const opened: PageState = {
			marks: {},
			markCauses: {},
			newSeen: storedNewSeen(),
		};
		if (!addressAtLoad) return opened;
		return Attention.show(opened, addressAtLoad);
	});
	const [rows, setRows] = useState<ActivityRow[]>([]);
	const feed = useRef<ReturnType<typeof ActivityFeed.open> | null>(null);
	// the page lands only once Activity is read: its acts weigh in the newest place
	const [caughtUp, setCaughtUp] = useState(false);

	const landing =
		caughtUp && page.shown === undefined ? landingOf(rows) : undefined;
	// biome-ignore lint/correctness/useExhaustiveDependencies: the landing's words, not its object, say when it changed.
	useEffect(() => {
		if (landing)
			setPage((current) =>
				current.shown ? current : Attention.show(current, landing),
			);
	}, [JSON.stringify(landing)]);

	useEffect(() => {
		const opened = ActivityFeed.open({
			readPage: activityPageAfter,
			spacingMs: ACTIVITY_READ_SPACING_MS,
			onRows: (fresh, catchingUp) => {
				setRows((held) => [...held, ...fresh].slice(-ROWS_KEPT));
				setPage((start) =>
					catchingUp
						? Attention.catchUp(start, fresh)
						: fresh.reduce(Attention.read, start),
				);
			},
			onCaughtUp: () => setCaughtUp(true),
		});
		feed.current = opened;
		return () => opened.close();
	}, []);

	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads the rows after the last one read (see-graph#D25).
	useEffect(() => {
		feed.current?.wake();
	}, [liveSeq]);

	// The graphs whose `new` the human saw stay seen across a restart (v2-F15).
	useEffect(() => {
		localStorage.setItem(NEW_SEEN_KEY, JSON.stringify(page.newSeen));
	}, [page.newSeen]);

	const show = (address: PageAddress) =>
		setPage((state) => Attention.show(state, address));
	return { page, rows, show };
}
