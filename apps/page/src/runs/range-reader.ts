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
export type AskedRange = Pick<
	RangeQuery,
	"graph" | "thread" | "replay" | "underWay"
> &
	Required<Pick<RangeQuery, "from" | "to">>;

export interface RangeReading<View extends RangeView> {
	/** The last good answer; none before the first. */
	answer?: RangeAnswerOf<View>;
	/** Why the last read failed; the next is made when the bench is heard. */
	problem?: string;
	readsEarlier?: boolean;
	/** The runs that came with a read after the first: new to whoever looks. */
	arrived?: ReadonlySet<string>;
}

export function rangePathOf(
	view: RangeView,
	asked: AskedRange & Pick<RangeQuery, "before" | "changed">,
): string {
	if (asked.replay)
		return `/api/range/${view}?${new URLSearchParams({ replay: asked.replay })}`;
	const query = new URLSearchParams({ from: asked.from, to: asked.to });
	for (const graph of asked.graph ?? []) query.append("graph", graph);
	if (asked.thread) query.set("thread", asked.thread);
	if (asked.underWay) query.set("underWay", "1");
	if (asked.before) query.set("before", asked.before);
	if (asked.changed) query.set("changed", asked.changed);
	return `/api/range/${view}?${query}`;
}

const READ_EVERY_MS = 1_000;

export interface RangeReader<View extends RangeView> {
	reading(): RangeReading<View>;
	subscribe(onChange: () => void): () => void;
	/** The range begins or ends elsewhere: read whole, what is held staying until then. */
	moveTo(asked: AskedRange): void;
	/** The records moved: what did is read, now or after the read under way. */
	tick(): void;
	/** The bench answers something else: a read that failed is made again. */
	heard(): void;
	/** The part before what is held is read. */
	earlier(): void;
}

/** Those held before, and the runs of this answer that none before it held. */
function arrivedIn(
	answer: RangeAnswerOf<RangeView>,
	before: RangeReading<RangeView>,
): ReadonlySet<string> {
	const arrived = before.arrived ?? new Set<string>();
	if (!before.answer || before.answer.runs === answer.runs) return arrived;
	const known = new Set(before.answer.runs.map(({ address }) => address));
	const last = before.answer.runs.at(-1)?.startedAt ?? "";
	const came = answer.runs.filter(
		({ address, startedAt }) => !known.has(address) && startedAt >= last,
	);
	return came.length === 0
		? arrived
		: new Set([...arrived, ...came.map(({ address }) => address)]);
}

export function openRange<View extends RangeView>(
	view: View,
	first: AskedRange,
	read: <T>(path: string) => Promise<JsonReading<T>> = readJson,
	pause: (ms: number) => Promise<unknown> = (ms) =>
		new Promise((wait) => setTimeout(wait, ms)),
): RangeReader<View> {
	type Answer = RangeAnswerOf<View>;
	let held: RangeReading<View> = {};
	let asked = first;
	/** What the answer held was asked with. */
	let heldOf = first;
	const listeners = new Set<() => void>();
	let isReading = false;
	let isDue = false;
	const tell = (next: RangeReading<View>) => {
		held = next;
		for (const listener of listeners) listener();
	};
	const readMoved = async (): Promise<void> => {
		const of = asked;
		const changed = of === heldOf ? held.answer?.stamp : undefined;
		const got = await read<Answer>(
			rangePathOf(view, { ...of, ...(changed && { changed }) }),
		);
		if ("problem" in got) {
			tell({ ...held, problem: got.problem });
			return;
		}
		heldOf = of;
		const { problem: _, ...rest } = held;
		const answer = withTick(rest.answer, got.value) as Answer;
		tell({ ...rest, answer, arrived: arrivedIn(answer, rest) });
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
		// said, and asked again once the bench is heard
		if ("problem" in got) return tell({ ...rest, problem: got.problem });
		// a whole answer came meanwhile: its own part before is another
		if (rest.answer?.earlier?.before !== before) return tell(rest);
		tell({ ...rest, answer: withEarlier(rest.answer, got.value) as Answer });
	};
	return {
		reading: () => held,
		subscribe(onChange) {
			listeners.add(onChange);
			return () => listeners.delete(onChange);
		},
		moveTo(next) {
			if (next.from === asked.from && next.to === asked.to) return;
			asked = next;
			// the bench away: read from there once it is heard
			if (held.problem === undefined) void tick();
		},
		tick: () => void tick(),
		heard: () => void (held.problem !== undefined && !isReading && tick()),
		earlier: () => void earlier(),
	};
}
