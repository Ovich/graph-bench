// What is being sent now, in memory, one per instance: every round's tries from the moment it starts (their numbers and
// their estimate, those not sent yet included), and the room the batches' labs enter, closed while the API asks to wait.
// If the instance ends it is gone, and nothing is to clean: what was never sent is on no record.
import type { Records } from "../records";

/** Sends in flight for all the batches together: six labs of three tries, what the field sent with no 429. */
const ROOM = 18;

interface Round {
	/** The variant whose tries these are; an ask's are none's. */
	variant?: string;
	/** Its first try's number, and how many. */
	from: number;
	tries: number;
	/** Those that have not ended. */
	open: number;
	/** One send's estimate, in dollars; null with no price. */
	each: number | null;
	experiment?: number;
	inRoom: boolean;
}

function roomMade() {
	const rounds = new Set<Round>();
	const waiting: { need: number; enter: () => void }[] = [];
	/** Places given to a lab that has not started its round yet. */
	let given = 0;
	let closedUntil = 0;
	/** What tries cost that no record took, by experiment: until the bench ends, when their rows are failed at their estimate. */
	const lost = new Map<number, number>();
	const used = () =>
		[...rounds].reduce(
			(sum, each) => sum + (each.inRoom ? each.open : 0),
			given,
		);
	const letIn = () => {
		const closedMs = closedUntil - Date.now();
		if (closedMs > 0 && waiting.length) return void setTimeout(letIn, closedMs);
		for (let next = waiting[0]; next; next = waiting[0]) {
			// one larger than the room goes alone, and nothing passes it
			if (used() > 0 && used() + next.need > ROOM) return;
			waiting.shift();
			given += next.need;
			next.enter();
		}
	};
	const openOf = (held: (round: Round) => boolean) => [...rounds].filter(held);
	return {
		/** A lab's turn, first come first served; what it gives back its place with, once its round has started or not. */
		enter: (need: number): Promise<() => void> =>
			new Promise((resolve) => {
				waiting.push({
					need,
					enter: () =>
						resolve(() => {
							given -= need;
							letIn();
						}),
				});
				letIn();
			}),
		/** A round's tries, from now until each has ended. */
		started: (round: Omit<Round, "open" | "from">, after: number) => {
			const held: Round = {
				...round,
				from:
					1 +
					Math.max(
						after,
						...openOf((each) => each.variant === round.variant).map(
							(each) => each.from + each.tries - 1,
						),
					),
				open: round.tries,
			};
			rounds.add(held);
			const ended = (tries: number) => {
				held.open -= tries;
				if (held.open <= 0) rounds.delete(held);
				letIn();
			};
			return {
				from: held.from,
				tryEnded: () => ended(1),
				/** The rest will not be sent. */
				over: () => ended(held.open),
			};
		},
		/** The API asks to slow down: no lab enters during the wait. */
		closedFor: (ms: number) => {
			closedUntil = Math.max(closedUntil, Date.now() + ms);
		},
		/** A variant's tries not ended, those not sent yet included. */
		inFlight: (variant: string): number =>
			openOf((each) => each.variant === variant).reduce(
				(sum, each) => sum + each.open,
				0,
			),
		/** The variants with tries in flight; undefined for an ask's. */
		variants: () => [...new Set([...rounds].map((each) => each.variant))],
		/** A try's cost that could not be recorded: counted here. */
		unrecorded: (experiment: number | undefined, dollars: number) => {
			if (experiment !== undefined)
				lost.set(experiment, (lost.get(experiment) ?? 0) + dollars);
		},
		/** What the sends in flight under some experiments may cost, and what could not be recorded. */
		dollars: (isOne: (experiment: number) => boolean): number =>
			[...lost].reduce((sum, [id, cost]) => sum + (isOne(id) ? cost : 0), 0) +
			openOf(
				(each) => each.experiment !== undefined && isOne(each.experiment),
			).reduce((sum, each) => sum + each.open * (each.each ?? 0), 0),
	};
}

const rooms = new WeakMap<Records, ReturnType<typeof roomMade>>();

/** What is in flight on the open experiment's question, under any experiment on it, as its spend is summed. */
export function dollarsInFlight(records: Records): number {
	const questionOf = (id: number) =>
		records.experiments.get(id)?.question.trim();
	const asked = records.experiments.current()?.question.trim();
	return roomOf(records).dollars((id) => questionOf(id) === asked);
}

export function roomOf(records: Records) {
	const held = rooms.get(records) ?? roomMade();
	rooms.set(records, held);
	return held;
}
