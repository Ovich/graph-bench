// What was recorded of each drawn step: over the runs of a range, or in one run whose tasks were not. A step nothing was
// recorded of may have run: it is drawn quiet, and never said not to have run.
import type {
	RangeGraphNode,
	RangeGraphSum,
	RunDetail,
} from "@graph-bench/contracts";
import { taskNodeOf } from "../calls";

const add = (one: number | null, other: number | null) =>
	one === null ? other : one + (other ?? 0);

/** What the range's runs come to in a step as it is drawn: `isClosed`, a subgraph stands for what is inside it. */
export function sumOfNode(
	sum: RangeGraphSum,
	id: string,
	isClosed: boolean,
): RangeGraphNode | undefined {
	const own = sum.nodes.find(({ node }) => node === id);
	if (!isClosed || !own) return own;
	const inside = sum.nodes.filter(({ node }) => node.startsWith(`${id}:`));
	return inside.reduce(
		(held, each) => ({
			...held,
			calls: held.calls + each.calls,
			// its own task's time holds theirs
			ms: own.ms === null ? add(held.ms, each.ms) : own.ms,
			untimed:
				own.ms === null ? Math.max(held.untimed, each.untimed) : own.untimed,
			cost: add(held.cost, each.cost),
			storeOps: held.storeOps + each.storeOps,
			writes: held.writes + each.writes,
		}),
		{ ...own, untimed: own.ms === null ? 0 : own.untimed },
	);
}

/** Whether something of a drawn step is in `recorded`; a subgraph's box with what is inside it. */
export const isRecorded = (id: string, recorded: Iterable<string>): boolean =>
	[...recorded].some((each) => each === id || each.startsWith(`${id}:`));

/**
 * The steps of a run no task was recorded of, in the order they began: those that made a call as they are given, one with
 * store operations only before the next that has both. A step stands directly above those inside it.
 */
export function stepsInOrder(
	called: string[],
	stored: string[],
	/** When a step began, where that is known: it places the step before all else. */
	startOf: (step: string) => number | undefined = () => undefined,
): string[] {
	const steps = [...called];
	let next: string | undefined;
	for (const step of [...new Set(stored)].reverse()) {
		if (!isRecorded(step, steps)) {
			const at = steps.findIndex((each) => next && isRecorded(next, [each]));
			steps.splice(at < 0 ? steps.length : at, 0, step);
		} else if (!steps.includes(step)) steps.push(step);
		next = step;
	}
	let last = 0;
	const timed = steps.map((step) => {
		last = startOf(step) ?? last;
		return { step, startMs: last };
	});
	timed.sort((one, other) => one.startMs - other.startMs);
	return nestedOrder(timed.map(({ step }) => step));
}

function nestedOrder(steps: string[], depth = 1): string[] {
	const groups = Map.groupBy(steps, (step) =>
		step.split(":").slice(0, depth).join(":"),
	);
	return [...groups].flatMap(([outer, held]) => {
		const inside = held.filter((step) => step !== outer);
		return [
			// what is around a step that ran, ran
			outer,
			...(inside.length > 0 ? nestedOrder(inside, depth + 1) : []),
		];
	});
}

/** The steps inside a subgraph that ran with no task of its inside recorded, as of a run whose history keeps its root only: each of them may have run. */
export function insideUnseenOf(run: RunDetail): (id: string) => boolean {
	const tasked = new Set(run.tasks.map(taskNodeOf));
	const unseen = [...tasked].filter(
		(box) => ![...tasked].some((each) => each.startsWith(`${box}:`)),
	);
	return (id) =>
		!tasked.has(id) && unseen.some((box) => id.startsWith(`${box}:`));
}

/** Steps as the drawing names them, for names that leave their subgraph out: `think` is `research:think` where only one is. */
export const drawnNamesOf = (names: string[], drawn: string[]): string[] =>
	names.map((name) => {
		if (drawn.includes(name)) return name;
		const inside = drawn.filter((id) => id.endsWith(`:${name}`));
		return inside.length === 1 ? (inside[0] as string) : name;
	});
