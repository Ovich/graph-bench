// The page's attention (see-graph#D4, #D28): new Activity rows through `Attention`; a click, a key or a scroll pauses; `f` follows.
import type { ActivityRow } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { Attention, type PageAddress, type PageState } from "../attention";

const FOLLOW_KEY = "f";

export interface PageAttention {
	page: PageState;
	rows: ActivityRow[];
	show: (address: PageAddress) => void;
}

export function usePageAttention(
	liveSeq: number,
	firstGraph?: string,
): PageAttention {
	const [page, setPage] = useState<PageState>({ following: true, marks: {} });
	const [rows, setRows] = useState<ActivityRow[]>([]);
	const readUpTo = useRef<number | null>(null);
	const lastAct = useRef<PageAddress | undefined>(undefined);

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
		fetch(`/api/activity?since=${since}`)
			.then((response) =>
				response.ok ? (response.json() as Promise<ActivityRow[]>) : [],
			)
			.then((fresh) => {
				if (!current) return;
				// The first read only catches up: rows from before the page opened mark, never move it.
				const catchingUp = readUpTo.current === null;
				if (fresh.length === 0) {
					readUpTo.current = since;
					return;
				}
				readUpTo.current = fresh[fresh.length - 1]?.seq ?? since;
				setRows((held) => [...held, ...fresh].slice(-200));
				setPage((start) => {
					let state = start;
					for (const row of fresh) {
						if (row.act && row.graphId)
							lastAct.current = { graphId: row.graphId, run: row.run };
						const seenAs = catchingUp ? { ...state, following: false } : state;
						state = Attention.apply(state, Attention.on(row, seenAs));
					}
					return state;
				});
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
			if (
				event.target instanceof HTMLInputElement ||
				event.target instanceof HTMLSelectElement
			)
				return;
			if (event.key !== FOLLOW_KEY) return pause();
			setPage((state) =>
				Attention.apply(
					{ ...state, following: true },
					lastAct.current ? { goTo: lastAct.current } : {},
				),
			);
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

	const show = (address: PageAddress) =>
		setPage((state) => Attention.apply(state, { goTo: address }));
	return { page, rows, show };
}
