// The page as the bench sees it open (dev tooling, never shipped): its live feed held, its state asked every 2 s and at
// each word of the feed, and, open on an experiment, that experiment's answers asked again as it asks them.

import {
	EXPERIMENTS_LISTED,
	EXPERIMENTS_LISTED_BEFORE,
} from "./page-addresses";

/** Where the page is: closed, on a screen that reads the state alone, on an experiment. */
export type Watched = "none" | "elsewhere" | "experiment";

const STATE_EVERY_MS = 2_000;
/** The page waits so long before it asks again what it has just read. */
const REREAD_AFTER_MS = 1_000;
const REQUEST_LIMIT_MS = 2 * 60_000;
const REFUSED_AGAIN_AFTER_MS = 250;
const SETTLED_LIMIT_MS = 3 * 60_000;
/** The page hears of a write within the feed's own look, and asks. */
const HEAVY_READ_LIMIT_MS = 10_000;

/** How long the page's first reads took, ms; the list is read on an experiment alone. */
export interface FirstAnswers {
	state?: number;
	list?: number;
}

export interface OpenPage {
	/** Each of its addresses has been answered once; throws when one was not within its limit. */
	firstAnswers: () => Promise<FirstAnswers>;
	/** Each of its addresses has been answered twice: its first reads are over; throws when one could not be asked. */
	settled: () => Promise<void>;
	/** The next read of the experiments begins; at once with none to come. */
	nextHeavyRead: () => Promise<void>;
	close: () => void;
}

/** An address asked until it is answered: the machine refuses one when too many wait already. */
async function answerOf(
	address: string,
	signal: AbortSignal,
): Promise<Response> {
	while (true) {
		try {
			return await fetch(address, { signal });
		} catch (error) {
			if (signal.aborted) throw error;
			await Bun.sleep(REFUSED_AGAIN_AFTER_MS);
		}
	}
}

/** One address, asked again when due, never twice at once; on a build that has none such, the one it had `before`. */
function reader(
	url: string,
	address: string,
	pauseMs: number,
	before?: string,
) {
	let asks = address;
	let isDue = false;
	let isReading = false;
	const closed = new AbortController();
	let answered = 0;
	let failure: string | undefined;
	let begun = Promise.withResolvers<void>();
	const first = Promise.withResolvers<number>();
	// one nobody waits for is told by `failure`
	first.promise.catch(() => undefined);
	const read = async () => {
		isDue = true;
		if (isReading) return;
		isReading = true;
		while (isDue && !closed.signal.aborted) {
			isDue = false;
			begun.resolve();
			begun = Promise.withResolvers();
			const asked = performance.now();
			try {
				const answer = await answerOf(
					`${url}${asks}`,
					AbortSignal.any([
						AbortSignal.timeout(REQUEST_LIMIT_MS),
						closed.signal,
					]),
				);
				await answer.arrayBuffer();
				if (before && answer.status === 404 && asks !== before) {
					asks = before;
					isDue = true;
					continue;
				}
				answered++;
				first.resolve(performance.now() - asked);
			} catch (error) {
				failure = `${address} not answered: ${(error as Error).message}`;
				first.reject(new Error(failure));
			}
			await Bun.sleep(pauseMs);
		}
		isReading = false;
	};
	return {
		read,
		answered: () => answered,
		failure: () => failure,
		nextBegins: () => begun.promise,
		first: first.promise,
		close: () => closed.abort(),
	};
}

export function pageOpened(
	url: string,
	watched: Watched,
	exp: string,
): OpenPage {
	if (watched === "none")
		return {
			firstAnswers: async () => ({}),
			settled: () => Bun.sleep(3_000),
			nextHeavyRead: async () => {},
			close: () => {},
		};
	const state = reader(url, "/api/state", 0);
	// `/api/experiments/<n>` answers 404 on a build before it, and costs it nothing
	const ofExperiment =
		watched === "experiment"
			? [
					reader(
						url,
						EXPERIMENTS_LISTED,
						REREAD_AFTER_MS,
						EXPERIMENTS_LISTED_BEFORE,
					),
					...["", "/versions/original"].map((of) =>
						reader(url, `/api/experiments/${exp}${of}`, REREAD_AFTER_MS),
					),
				]
			: [];
	const readers = [state, ...ofExperiment];
	const readAll = () => {
		for (const each of readers) void each.read();
	};
	readAll();
	const timer = setInterval(() => void state.read(), STATE_EVERY_MS);
	const feed = new AbortController();
	void (async () => {
		const live = await answerOf(`${url}/api/live`, feed.signal);
		for await (const _ of live.body as unknown as AsyncIterable<Uint8Array>)
			readAll();
	})().catch(() => undefined);
	return {
		firstAnswers: async () => {
			const [state, list] = await Promise.all(
				readers.map((each) => each.first),
			);
			return { state, list };
		},
		settled: async () => {
			const deadline = performance.now() + SETTLED_LIMIT_MS;
			while (readers.some((each) => each.answered() < 2)) {
				const failed = readers.flatMap((each) => each.failure() ?? []);
				if (failed.length) throw new Error(failed.join("; "));
				if (performance.now() > deadline)
					throw new Error("the page's first reads are not over");
				readAll();
				await Bun.sleep(500);
			}
		},
		nextHeavyRead: async () => {
			await Promise.race([
				(ofExperiment[0] ?? state).nextBegins(),
				Bun.sleep(HEAVY_READ_LIMIT_MS),
			]);
		},
		close: () => {
			clearInterval(timer);
			feed.abort();
			for (const each of readers) each.close();
		},
	};
}
