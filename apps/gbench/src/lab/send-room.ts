// What is being sent now, in memory, one per instance: every round's tries from the moment it starts (their numbers and
// their estimate, those not sent yet included), and the room the batches' labs enter, closed while the API asks to wait.
// If the instance ends it is gone, and nothing is to clean: what was never sent is on no record.
import { type Records, Records as RecordsOf } from "../records";

/** Sends in flight for all the batches together: six labs of three tries, what the field sent with no 429. */
const ROOM = 18;

interface Round {
	lab: string;
	/** The variant whose tries these are; an ask's are none's. */
	variant?: string;
	/** Its first try's number, and how many. */
	from: number;
	tries: number;
	/** Those that have not ended. */
	open: number;
	/** One send's estimate, in dollars; null with no price. */
	each: number | null;
	inRoom: boolean;
}

function roomMade() {
	const rounds = new Set<Round>();
	const waiting: { need: number; enter: () => void }[] = [];
	/** Places given to a lab that has not started its round yet. */
	let given = 0;
	let closedUntil = 0;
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
	/** In the records, for the page's thread (page-apart#D4): the lab's sends, by variant. */
	const keepNow = ({ now }: Pick<Records, "now">, lab: string) => {
		const inFlight: Record<string, number> = {};
		for (const each of rounds)
			if (each.lab === lab && each.variant !== undefined)
				inFlight[each.variant] = (inFlight[each.variant] ?? 0) + each.open;
		now.keepLab(lab, Object.keys(inFlight).length ? { inFlight } : undefined);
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
		started: (
			records: Pick<Records, "now">,
			round: Omit<Round, "open" | "from">,
			after: number,
		) => {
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
			keepNow(records, held.lab);
			const ended = (tries: number) => {
				held.open -= tries;
				if (held.open <= 0) rounds.delete(held);
				keepNow(records, held.lab);
				letIn();
			};
			return {
				from: held.from,
				tryEnded: () => ended(1),
				/** The rest will not be sent. */
				over: () => ended(held.open),
			};
		},
		/** The API asks to slow down: no lab enters during the wait. Whether it begins a wait, the room open till now (T123:
		 * each wait said once). */
		closedFor: (ms: number): boolean => {
			const isNew = closedUntil <= Date.now();
			closedUntil = Math.max(closedUntil, Date.now() + ms);
			return isNew;
		},
		/** A variant's tries not ended, those not sent yet included. */
		inFlight: (variant: string): number =>
			openOf((each) => each.variant === variant).reduce(
				(sum, each) => sum + each.open,
				0,
			),
		/** The variants with tries in flight; undefined for an ask's. */
		variants: () => [...new Set([...rounds].map((each) => each.variant))],
	};
}

export const roomOf = (records: Records) =>
	RecordsOf.memoryOf(records, "send room", roomMade);

/** A variant's samples not ended, as the bench that sends them knows. */
export const inFlightOf = (
	{ records }: { records: Records },
	{ name }: { name: string },
): number => roomOf(records).inFlight(name);
