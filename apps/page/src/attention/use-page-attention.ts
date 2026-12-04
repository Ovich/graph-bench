// The page's attention (see-graph#D4, #D28): new Activity rows through `Attention`; a click, a key or a scroll pauses; `f` follows.
import type { ActivityRow } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { Attention, type PageAddress, type PageState } from "./page-attention";

/** At most this many rows per `/api/activity` page; the catch-up reads every page (v2-F15). */
const ACTIVITY_PAGE_MAX = 500;
/** Where the page remembers, per graph, the newest `new` mark the person saw (the browser's, as the theme is). */
const NEW_SEEN_KEY = "graph-bench.new-seen";
const newSeenUpTo = (): Record<string, number> => {
	try {
		return JSON.parse(localStorage.getItem(NEW_SEEN_KEY) ?? "{}") as Record<
			string,
			number
		>;
	} catch {
		return {};
	}
};
/** The Activity rows the page keeps for its line. */
const ROWS_KEPT = 200;

export interface PageAttention {
	page: PageState;
	rows: ActivityRow[];
	show: (address: PageAddress) => void;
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

export function usePageAttention(
	liveSeq: number,
	firstGraph?: string,
): PageAttention {
	const [page, setPage] = useState<PageState>({ following: true, marks: {} });
	const [rows, setRows] = useState<ActivityRow[]>([]);
	const readUpTo = useRef<number | null>(null);

	useEffect(() => {
		if (page.shown === undefined && firstGraph)
			setPage((current) =>
				Attention.apply(current, { goTo: { graphId: firstGraph } }),
			);
	}, [firstGraph, page.shown]);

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
						? Attention.catchUp(start, fresh, newSeenUpTo())
						: fresh.reduce(Attention.read, start),
				);
			})
			.catch(() => undefined);
		return () => {
			current = false;
		};
	}, [liveSeq]);

	useEffect(() => {
		const pause = () =>
			setPage((state) =>
				state.following ? { ...state, following: false } : state,
			);
		const onKey = (event: KeyboardEvent) => {
			const place =
				event.target instanceof HTMLInputElement ||
				event.target instanceof HTMLSelectElement
					? "field"
					: "page";
			setPage((state) => Attention.key(state, event.key, place));
		};
		window.addEventListener("pointerdown", pause);
		window.addEventListener("wheel", pause, { passive: true });
		window.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("pointerdown", pause);
			window.removeEventListener("wheel", pause);
			window.removeEventListener("keydown", onKey);
		};
	}, []);

	// A graph shown: its `new` mark is seen up to the newest row read, and stays cleared across a restart (v2-F15).
	// biome-ignore lint/correctness/useExhaustiveDependencies: each batch of rows read moves what was seen.
	useEffect(() => {
		const graphId = page.shown?.graphId;
		const upTo = readUpTo.current;
		if (!graphId || upTo === null) return;
		const seen = newSeenUpTo();
		if ((seen[graphId] ?? 0) >= upTo) return;
		localStorage.setItem(
			NEW_SEEN_KEY,
			JSON.stringify({ ...seen, [graphId]: upTo }),
		);
	}, [page.shown?.graphId, rows]);

	const show = (address: PageAddress) =>
		setPage((state) => Attention.apply(state, { goTo: address }));
	return { page, rows, show };
}
