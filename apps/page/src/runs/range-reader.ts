// One view's read of a range: whole at first, then at each move of the records only the runs that moved, one read at a
// time and a second apart (AGENTS.md rule 0f); the parts before when they are asked. A read that fails keeps what was
// read, says why and is made again once the bench is heard: while it is away nothing is asked of it (V2-25).
import type {
	RangeAnswerOf,
	RangeQuery,
	RangeView,
} from "@graph-bench/contracts";
import { type JsonReading, readJson } from "../lib/read-json";
import { withEarlier, withTick } from "./range-answer";

/** What a range is asked with, less what only the reading of it knows. */
export type AskedRange = Pick<RangeQuery, "graph" | "thread"> &
	Required<Pick<RangeQuery, "from" | "to">>;

export interface RangeReading<View extends RangeView> {
	/** The last good answer; none before the first. */
	answer?: RangeAnswerOf<View>;
	/** Why the last read failed; the next is made when the bench is heard. */
	problem?: string;
	readsEarlier?: boolean;
}

export function rangePathOf(
	view: RangeView,
	asked: AskedRange & Pick<RangeQuery, "before" | "changed">,
): string {
	const query = new URLSearchParams({ from: asked.from, to: asked.to });
	for (const graph of asked.graph ?? []) query.append("graph", graph);
	if (asked.thread) query.set("thread", asked.thread);
	if (asked.before) query.set("before", asked.before);
	if (asked.changed) query.set("changed", asked.changed);
	return `/api/range/${view}?${query}`;
}

const READ_EVERY_MS = 1_000;

export interface RangeReader<View extends RangeView> {
	reading(): RangeReading<View>;
	subscribe(onChange: () => void): () => void;
	/** The records moved: what did is read, now or after the read under way. */
	tick(): void;
	/** The bench answers something else: a read that failed is made again. */
	heard(): void;
	/** The part before what is held is read. */
	earlier(): void;
}

export function openRange<View extends RangeView>(
	view: View,
	asked: AskedRange,
	read: <T>(path: string) => Promise<JsonReading<T>> = readJson,
	pause: (ms: number) => Promise<unknown> = (ms) =>
		new Promise((wait) => setTimeout(wait, ms)),
): RangeReader<View> {
	type Answer = RangeAnswerOf<View>;
	let held: RangeReading<View> = {};
	const listeners = new Set<() => void>();
	let isReading = false;
	let isDue = false;
	const tell = (next: RangeReading<View>) => {
		held = next;
		for (const listener of listeners) listener();
	};
	const readMoved = async (): Promise<void> => {
		const changed = held.answer?.stamp;
		const got = await read<Answer>(
			rangePathOf(view, { ...asked, ...(changed && { changed }) }),
		);
		if ("problem" in got) {
			tell({ ...held, problem: got.problem });
			return;
		}
		const { problem: _, ...rest } = held;
		tell({ ...rest, answer: withTick(rest.answer, got.value) as Answer });
	};
	const tick = async () => {
		isDue = true;
		if (isReading) return;
		isReading = true;
		// nobody looks: what is due waits for the next one who does
		while (isDue && listeners.size > 0) {
			isDue = false;
			await readMoved();
			await pause(READ_EVERY_MS);
		}
		isReading = false;
	};
	const earlier = async () => {
		const before = held.answer?.earlier?.before;
		if (!before || held.readsEarlier) return;
		tell({ ...held, readsEarlier: true });
		const got = await read<Answer>(rangePathOf(view, { ...asked, before }));
		const { readsEarlier: _, ...rest } = held;
		// a whole answer came meanwhile: its own part before is another
		if ("problem" in got || rest.answer?.earlier?.before !== before)
			return tell(rest);
		tell({ ...rest, answer: withEarlier(rest.answer, got.value) as Answer });
	};
	return {
		reading: () => held,
		subscribe(onChange) {
			listeners.add(onChange);
			return () => listeners.delete(onChange);
		},
		tick: () => void tick(),
		heard: () => void (held.problem !== undefined && !isReading && tick()),
		earlier: () => void earlier(),
	};
}
