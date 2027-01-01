// A small request of the page every 50 ms, whatever the ones before still wait for (dev tooling, never shipped): what
// anything else of the page would have waited at that moment.

const EVERY_MS = 50;
/** A wait a person may notice, and what is counted as one. */
const WAITED_MS = 60;
const REQUEST_LIMIT_MS = 2 * 60_000;
/** A command's kept answer, of one that never was: an address of the page's, so whoever answers the page answers it, and
 * next to nothing to read. */
const ASKED = "/api/commands/never-typed";
/** What only that route says: a 404 for no route at all would be said by a server that has nothing else to do. */
const ITS_ANSWER = "its answer is kept no more";

/** One request: when it was sent (`performance.now()`), how long its answer took. */
export interface Wait {
	at: number;
	ms: number;
}

export interface Waits {
	/** The share of the time during which a request had waited, or would, over 60 ms. */
	share: number;
	/** 95 of 100 waited no longer, ms. */
	ninetyFifth: number;
	longest: number;
}

export interface WaitsWatched {
	/** Every wait until now, those still under way included, once over; throws when one was not answered by its route.
	 * One the machine refused, too many waiting already, waited until the next answer. */
	soFar: () => Promise<Wait[]>;
	stop: () => void;
}

export function waitsWatched(url: string): WaitsWatched {
	const waits: Wait[] = [];
	const underWay = new Set<Promise<void>>();
	const notAnswered: string[] = [];
	let nextAnswer = Promise.withResolvers<void>();
	const answered = async (): Promise<string> => {
		const limit = AbortSignal.timeout(REQUEST_LIMIT_MS);
		try {
			const answer = await fetch(`${url}${ASKED}`, { signal: limit });
			const text = await answer.text();
			nextAnswer.resolve();
			nextAnswer = Promise.withResolvers();
			return text;
		} catch (error) {
			if (limit.aborted) return (error as Error).message;
			// not sent again: the one sent every 50 ms finds the next answer, and the pile stays as it is
			const isAnswering = await Promise.race([
				nextAnswer.promise.then(() => true),
				Bun.sleep(REQUEST_LIMIT_MS).then(() => false),
			]);
			return isAnswering ? ITS_ANSWER : (error as Error).message;
		}
	};
	const send = () => {
		const at = performance.now();
		const sent = answered().then((text) => {
			if (text !== ITS_ANSWER) notAnswered.push(text);
			waits.push({ at, ms: performance.now() - at });
			underWay.delete(sent);
		});
		underWay.add(sent);
	};
	const timer = setInterval(send, EVERY_MS);
	return {
		soFar: async () => {
			await Promise.all(underWay);
			if (notAnswered.length)
				throw new Error(
					`${notAnswered.length} small requests (${ASKED}) not answered by their route: ${notAnswered[0]}`,
				);
			return [...waits];
		},
		stop: () => clearInterval(timer),
	};
}

export function waitsBetween(
	all: readonly Wait[],
	from: number,
	to: number,
): Waits {
	const waits = all
		.filter(({ at }) => at >= from && at < to)
		.toSorted((one, other) => one.at - other.at);
	const times = waits.map(({ ms }) => ms).toSorted((one, other) => one - other);
	let waited = 0;
	let countedTo = from;
	for (const { at, ms } of waits) {
		if (ms <= WAITED_MS) continue;
		const until = Math.min(at + ms, to);
		waited += Math.max(0, until - Math.max(at, countedTo));
		countedTo = Math.max(countedTo, until);
	}
	return {
		share: waited / (to - from),
		ninetyFifth: times[Math.floor(times.length * 0.95)] ?? 0,
		longest: times.at(-1) ?? 0,
	};
}
