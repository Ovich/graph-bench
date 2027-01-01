// The page as the bench sees it open (dev tooling, never shipped): its live feed held, its state asked every 2 s and at
// each word of the feed, and, open on an experiment, that experiment's answers asked again as it asks them.

/** Where the page is: closed, on a screen that reads the state alone, on an experiment. */
export type Watched = "none" | "elsewhere" | "experiment";

const STATE_EVERY_MS = 2_000;
/** The page waits so long before it asks again what it has just read. */
const REREAD_AFTER_MS = 1_000;
const REQUEST_LIMIT_MS = 2 * 60_000;
const SETTLED_LIMIT_MS = 3 * 60_000;
/** The page hears of a write within the feed's own look, and asks. */
const HEAVY_READ_LIMIT_MS = 10_000;

export interface OpenPage {
	/** Each of its addresses has been answered twice: its first reads are over; throws when one could not be asked. */
	settled: () => Promise<void>;
	/** The next read of the experiments begins; at once with none to come. */
	nextHeavyRead: () => Promise<void>;
	close: () => void;
}

/** One address, asked again when due, never twice at once. */
function reader(url: string, address: string, pauseMs: number) {
	let isDue = false;
	let isReading = false;
	let isClosed = false;
	let answered = 0;
	let failure: string | undefined;
	let begun = Promise.withResolvers<void>();
	const read = async () => {
		isDue = true;
		if (isReading) return;
		isReading = true;
		while (isDue && !isClosed) {
			isDue = false;
			begun.resolve();
			begun = Promise.withResolvers();
			await fetch(`${url}${address}`, {
				signal: AbortSignal.timeout(REQUEST_LIMIT_MS),
			})
				.then((answer) => answer.arrayBuffer())
				.then(() => answered++)
				.catch((error: Error) => {
					failure = `${address} not answered: ${error.message}`;
				});
			await Bun.sleep(pauseMs);
		}
		isReading = false;
	};
	return {
		read,
		answered: () => answered,
		failure: () => failure,
		nextBegins: () => begun.promise,
		close: () => {
			isClosed = true;
		},
	};
}

export function pageOpened(
	url: string,
	watched: Watched,
	exp: string,
): OpenPage {
	if (watched === "none")
		return {
			settled: () => Bun.sleep(3_000),
			nextHeavyRead: async () => {},
			close: () => {},
		};
	const state = reader(url, "/api/state", 0);
	// `/api/experiments/<n>` answers 404 on a build before it, and costs it nothing
	const ofExperiment =
		watched === "experiment"
			? [
					"/api/experiments",
					`/api/experiments/${exp}`,
					`/api/experiments/${exp}/versions/original`,
				].map((address) => reader(url, address, REREAD_AFTER_MS))
			: [];
	const readers = [state, ...ofExperiment];
	const readAll = () => {
		for (const each of readers) void each.read();
	};
	readAll();
	const timer = setInterval(() => void state.read(), STATE_EVERY_MS);
	const feed = new AbortController();
	void (async () => {
		const live = await fetch(`${url}/api/live`, { signal: feed.signal });
		for await (const _ of live.body as unknown as AsyncIterable<Uint8Array>)
			readAll();
	})().catch(() => undefined);
	return {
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
