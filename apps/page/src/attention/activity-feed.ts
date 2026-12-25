// The page's read of Activity (see-graph#D25): its history once, then only the rows after the last one read. One read at
// a time: a live move during a read asks for one more read after it, never a restart (W-1, W-4: a slow catch-up was
// cancelled by each move and began again from 0, so it never ended and Activity stayed empty).
import type { ActivityRow } from "@graph-bench/contracts";

/** At most this many rows per `/api/activity` page; the catch-up reads every page (v2-F15). */
export const ACTIVITY_PAGE_MAX = 500;
/** Between two reads of Activity at least this long, however fast the live feed moves (W-1). */
export const ACTIVITY_READ_SPACING_MS = 1000;

interface ActivityFeedOptions {
	/** One page of rows after `since`, at most `ACTIVITY_PAGE_MAX`; an empty page on a refused read. */
	readPage: (since: number) => Promise<ActivityRow[]>;
	spacingMs: number;
	/** The rows read, oldest first; `catchingUp` on the history's read. */
	onRows: (fresh: ActivityRow[], catchingUp: boolean) => void;
	/** Once, when the history's read ends (read or not). */
	onCaughtUp: () => void;
}

interface ActivityFeedHandle {
	/** Something changed: read what is after the last row (now, or once the read under way ends). */
	wake: () => void;
	close: () => void;
}

const pause = (ms: number) =>
	new Promise<void>((resume) => setTimeout(resume, ms));

function open(options: ActivityFeedOptions): ActivityFeedHandle {
	let readUpTo: number | null = null;
	let reading = false;
	let readAgain = false;
	let closed = false;

	const rowsAfter = async (since: number): Promise<ActivityRow[]> => {
		const read: ActivityRow[] = [];
		let after = since;
		while (!closed) {
			const page = await options.readPage(after);
			read.push(...page);
			const last = page[page.length - 1];
			if (!last || page.length < ACTIVITY_PAGE_MAX) break;
			after = last.seq;
		}
		return read;
	};

	const readOnce = async () => {
		const catchingUp = readUpTo === null;
		const since = readUpTo ?? 0;
		try {
			const fresh = await rowsAfter(since);
			if (closed) return;
			readUpTo = fresh[fresh.length - 1]?.seq ?? since;
			if (fresh.length > 0) options.onRows(fresh, catchingUp);
		} catch {
			// a refused read leaves the last row where it was; the next move reads again
		}
		if (catchingUp && !closed) options.onCaughtUp();
	};

	const readWhileAsked = async () => {
		reading = true;
		do {
			readAgain = false;
			await readOnce();
			// a move in this pause is read after it: at most one read per spacing
			if (!closed) await pause(options.spacingMs);
		} while (readAgain && !closed);
		reading = false;
	};

	return {
		wake: () => {
			if (closed) return;
			if (reading) readAgain = true;
			else void readWhileAsked();
		},
		close: () => {
			closed = true;
		},
	};
}

export const ActivityFeed = { open };
