// Replays in flight, as many as the model's API takes (T45, T148): 4 at first (fewer under a lower cap), halved when a rate
// or capacity limit is met (once for the replays sent together, never under one), raised by one, up to the project's "at
// once", after as many clean replays as go at once, or, a limit met, after each 10. A limited replay waits 10 s, 30 s,
// then 90 s, jittered, or longer when the API asked, and goes back in the queue; once its waits would pass 10 minutes it
// is given up as rate limited.

/** What the line under way says while replays wait out a limit: `show`, `judge` and the page read it. */
export const RATE_LIMIT_WAITING = "waiting on the model's rate limit";

/** How long the API is left alone after its first, second, third and later limits. */
export interface RateLimitWaits {
	waitsMs: readonly number[];
	/** How long one replay may wait in all. */
	mostMs: number;
}

const RATE_LIMIT_WAITS: RateLimitWaits = {
	waitsMs: [10_000, 30_000, 90_000],
	mostMs: 10 * 60_000,
};
/** Replays sent at once before the API has said anything of its limit (T148). */
const AT_ONCE_FIRST = 4;
/** Replays sent at once at first under a cap of `most`. */
export const atOnceFirst = (most: number): number =>
	Math.min(AT_ONCE_FIRST, most);
/** Clean replays in a row before one more is sent at once, once a limit was met. */
const CLEAN_TO_RISE = 10;

export class RateLimitRoom {
	atOnce: number;
	inFlight = 0;
	/** Replays waiting out a limit, to go back in the queue. */
	waiting = 0;
	/** When each wait ends, epoch ms: the soonest is the next try. */
	private ends: number[] = [];
	private clean = 0;
	/** A limit met since the last replay went out: the others sent with it meet the same one. */
	private isHalved = false;
	/** The API said what it takes: more is tried slowly from there on. */
	private isLimitKnown = false;
	private wakers: (() => void)[] = [];

	constructor(
		readonly most: number,
		private readonly waits: RateLimitWaits = RATE_LIMIT_WAITS,
	) {
		this.atOnce = atOnceFirst(most);
	}

	hasRoom = (): boolean => this.inFlight < this.atOnce;

	/** Resolved at the next change: a replay back, room made, a wait over. */
	changed = (): Promise<void> => new Promise((wake) => this.wakers.push(wake));

	sent(): void {
		this.inFlight++;
		this.isHalved = false;
	}

	back({ isClean }: { isClean: boolean }): void {
		this.inFlight--;
		const toRise = this.isLimitKnown ? CLEAN_TO_RISE : this.atOnce;
		if (isClean && ++this.clean >= toRise && this.atOnce < this.most) {
			this.atOnce++;
			this.clean = 0;
		}
		this.wake();
	}

	/**
	 * A limit met on a replay's `times`th send, `waitedMs` waited before: fewer at once, and the wait before it is sent
	 * again; none once that would pass the most a replay waits.
	 */
	limited(
		times: number,
		waitedMs: number,
		retryAfterMs = 0,
	): number | undefined {
		if (!this.isHalved) this.atOnce = Math.max(1, Math.floor(this.atOnce / 2));
		this.isHalved = true;
		this.isLimitKnown = true;
		this.clean = 0;
		const { waitsMs, mostMs } = this.waits;
		const base = waitsMs[Math.min(times, waitsMs.length) - 1] ?? 0;
		const ms = Math.max(base * (0.75 + Math.random() / 2), retryAfterMs);
		return waitedMs + ms > mostMs ? undefined : ms;
	}

	/** `ms` waited, then `again` (back in the queue). */
	async waitThen(ms: number, again: () => void): Promise<void> {
		const end = Date.now() + ms;
		this.waiting++;
		this.ends.push(end);
		await Bun.sleep(ms);
		this.waiting--;
		this.ends.splice(this.ends.indexOf(end), 1);
		again();
		this.wake();
	}

	/** When the soonest waiting replay is sent again, epoch ms. */
	nextTry = (): number | undefined =>
		this.ends.length ? Math.min(...this.ends) : undefined;

	/** Every replay waiting for room looks again: what is under way stopped, say. */
	wake(): void {
		for (const wake of this.wakers.splice(0)) wake();
	}
}
