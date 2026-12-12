// The page's attention (see-graph#D4, #D28): new Activity rows through `Attention`; the page always follows.
import type { ActivityRow } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { Attention, type PageAddress, type PageState } from "./page-attention";

/** At most this many rows per `/api/activity` page; the catch-up reads every page (v2-F15). */
const ACTIVITY_PAGE_MAX = 500;
/** Where the page remembers the graphs whose `new` mark the person saw (the browser's, as the theme is; v2-F15). */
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
	/** Back or Forward: the address restored (call-labs D36). */
	restore: (address: PageAddress) => void;
}

async function rowsAfter(since: number): Promise<ActivityRow[]> {
	const read: ActivityRow[] = [];
	let after = since;
	for (;;) {
		const response = await fetch(`/api/activity?since=${after}`);
		if (!response.ok) return read;
		const page = (await response.json()) as ActivityRow[];
		read.push(...page);
		const last = page[page.length - 1];
		if (!last || page.length < ACTIVITY_PAGE_MAX) return read;
		after = last.seq;
	}
}

/**
 * `addressAtLoad`: the place the URL's hash names as the page loads (a reload). The page opens there, never on the
 * newest act over the hash; the first new act moves it (experience-fixes#D16, v2-F14).
 */
export function usePageAttention(
	liveSeq: number,
	landingGraph?: string,
	addressAtLoad?: PageAddress,
): PageAttention {
	const [page, setPage] = useState<PageState>(() => {
		const opened: PageState = { marks: {}, newSeen: storedNewSeen() };
		if (!addressAtLoad) return opened;
		return Attention.apply(opened, { goTo: addressAtLoad });
	});
	const [rows, setRows] = useState<ActivityRow[]>([]);
	const readUpTo = useRef<number | null>(null);
	// a graph is where the page lands only once Activity, read first, names no newer place
	const [caughtUp, setCaughtUp] = useState(false);

	useEffect(() => {
		if (caughtUp && page.shown === undefined && landingGraph)
			setPage((current) =>
				Attention.apply(current, { goTo: { graphId: landingGraph } }),
			);
	}, [caughtUp, landingGraph, page.shown]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: each live seq reads the rows after the last one read (see-graph#D25).
	useEffect(() => {
		let current = true;
		const since = readUpTo.current ?? 0;
		const catchingUp = readUpTo.current === null;
		rowsAfter(since)
			.then((fresh) => {
				if (!current) return;
				readUpTo.current = fresh[fresh.length - 1]?.seq ?? since;
				if (fresh.length === 0) return;
				setRows((held) => [...held, ...fresh].slice(-ROWS_KEPT));
				setPage((start) =>
					catchingUp
						? Attention.catchUp(start, fresh)
						: fresh.reduce(Attention.read, start),
				);
			})
			.catch(() => undefined)
			.finally(() => {
				if (current) setCaughtUp(true);
			});
		return () => {
			current = false;
		};
	}, [liveSeq]);

	// The graphs whose `new` the person saw stay seen across a restart (v2-F15).
	useEffect(() => {
		localStorage.setItem(NEW_SEEN_KEY, JSON.stringify(page.newSeen));
	}, [page.newSeen]);

	const show = (address: PageAddress) =>
		setPage((state) => Attention.apply(state, { goTo: address }));
	const restore = (address: PageAddress) =>
		setPage((state) => Attention.apply(state, { goTo: address }));
	return { page, rows, show, restore };
}
