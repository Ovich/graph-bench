// The page's attention (see-graph#D4, #D28): new Activity rows through `Attention`; a click, a key or a scroll pauses; `f` follows.
import type { ActivityRow } from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { isTextField } from "../lib/text-field";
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
/** Whether this tab's page was following, kept so a reload follows or holds as it did (experience-fixes#D16, v2-F14). */
const FOLLOWING_KEY = "gbench.following";
/** The Activity rows the page keeps for its line. */
const ROWS_KEPT = 200;

interface PageAttention {
	page: PageState;
	rows: ActivityRow[];
	show: (address: PageAddress) => void;
	/** Back or Forward: the address restored, following paused (call-labs D36). */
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
 * `addressAtLoad`: the place the URL's hash names as the page loads (a reload). The page opens there, held, unless this
 * tab's page was following; never on the newest act over the hash (experience-fixes#D16, v2-F14).
 */
export function usePageAttention(
	liveSeq: number,
	landingGraph?: string,
	addressAtLoad?: PageAddress,
): PageAttention {
	const [page, setPage] = useState<PageState>(() => {
		const opened: PageState = {
			following: true,
			marks: {},
			newSeen: storedNewSeen(),
		};
		if (!addressAtLoad) return opened;
		const following = sessionStorage.getItem(FOLLOWING_KEY) === "true";
		return Attention.apply({ ...opened, following }, { goTo: addressAtLoad });
	});
	useEffect(() => {
		sessionStorage.setItem(FOLLOWING_KEY, String(page.following));
	}, [page.following]);
	const [rows, setRows] = useState<ActivityRow[]>([]);
	const readUpTo = useRef<number | null>(null);

	useEffect(() => {
		if (page.shown === undefined && landingGraph)
			setPage((current) =>
				Attention.apply(current, { goTo: { graphId: landingGraph } }),
			);
	}, [landingGraph, page.shown]);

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
			.catch(() => undefined);
		return () => {
			current = false;
		};
	}, [liveSeq]);

	useEffect(() => {
		const pause = (event: Event) => {
			// Pause, Continue, the theme and the Activity toggles keep following (experience-fixes#D14, amends PD34).
			if (keepsFollowing(event.target)) return;
			setPage((state) =>
				state.following ? { ...state, following: false } : state,
			);
		};
		const onKey = (event: KeyboardEvent) => {
			const place = isTextField(event.target) ? "field" : "page";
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

	// The graphs whose `new` the person saw stay seen across a restart (v2-F15).
	useEffect(() => {
		localStorage.setItem(NEW_SEEN_KEY, JSON.stringify(page.newSeen));
	}, [page.newSeen]);

	const show = (address: PageAddress) =>
		setPage((state) => Attention.apply(state, { goTo: address }));
	const restore = (address: PageAddress) =>
		setPage((state) => ({
			...Attention.apply(state, { goTo: address }),
			following: false,
		}));
	return { page, rows, show, restore };
}

/** A control marked `data-keeps-following` is the page's chrome: pressing it is no move away from what is followed (experience-fixes#D14). */
const keepsFollowing = (target: EventTarget | null): boolean =>
	target instanceof Element &&
	target.closest("[data-keeps-following]") !== null;
