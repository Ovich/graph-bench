// A small request of the page every 50 ms, whatever the ones before still wait for (dev tooling, never shipped): what
// anything else of the page would have waited at that moment.

const EVERY_MS = 50;
/** A wait a person may notice, and what is counted as one. */
const WAITED_MS = 60;
const REQUEST_LIMIT_MS = 2 * 60_000;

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
	/** Every wait until now, those still under way included, once over. */
	soFar: () => Promise<Wait[]>;
	stop: () => void;
}

export function waitsWatched(url: string): WaitsWatched {
	const waits: Wait[] = [];
	const underWay = new Set<Promise<void>>();
	const send = () => {
		const at = performance.now();
		// an address no route answers: nothing is read for it
		const sent = fetch(`${url}/api/no-such-address`, {
			signal: AbortSignal.timeout(REQUEST_LIMIT_MS),
		})
			.then((answer) => answer.text())
			.catch(() => undefined)
			.then(() => {
				waits.push({ at, ms: performance.now() - at });
				underWay.delete(sent);
			});
		underWay.add(sent);
	};
	const timer = setInterval(send, EVERY_MS);
	return {
		soFar: async () => {
			await Promise.all(underWay);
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
