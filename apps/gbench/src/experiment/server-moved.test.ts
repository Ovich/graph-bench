// A try whose version's server moved (T17): a check may start the server anew on another port, or it may go while the
// line runs; every replay goes to the server as it is now, sent again once where it met none, and a server gone for good
// stops the line with why, never the same line twice for the same cause.
import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReplayEnded } from "../replay";
import { type Shop, shopWith } from "./shop.fixture";

setDefaultTimeout(30_000);

/** The shop's replays behind a server that moves: to another port at each check, after so many replays, or for good. */
function serverMoving(
	shop: Shop,
	moves: { atCheck?: boolean; afterReplays?: number; forGood?: boolean },
) {
	let port = 9000;
	let replays = 0;
	const urlOf = (at: number) => `http://localhost:${at}`;
	const given = shop.ways.sender;
	if (!given) throw new Error("the shop has no sender");
	shop.ways.sender = (records, reach) => {
		const inner = given(records, reach);
		return {
			...inner,
			check: async (found, version) => {
				if (moves.atCheck || moves.forGood) port++;
				const url = urlOf(port);
				return {
					...(await inner.check(found, version)),
					served: { url, port, pid: 1 },
					connection: { url, headers: {} },
				} as never;
			},
			replay: async (target, found, id) => {
				replays++;
				if (replays === moves.afterReplays) port++;
				if (moves.forGood || target.connection.url !== urlOf(port))
					throw new ReplayEnded(
						{ kind: "unreachable" },
						`v1's server at ${target.connection.url} does not answer: nothing listens there`,
					);
				return inner.replay(target, found, id);
			},
		};
	};
}

test("a server started anew at each case's check: every replay goes to the one serving now", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	serverMoving(shop, { atCheck: true });
	const tried = await shop.judged(shop.tryIt(shop.worktree("work", "Monday")));
	expect(tried.text).toStartWith("v1 · it says: Monday");
});

test("a server that moves while the line runs: the replay that met nothing is sent again on it, and the try completes", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	serverMoving(shop, { afterReplays: 3 });
	const sentBefore = shop.sent.length;
	const tried = await shop.judged(shop.tryIt(shop.worktree("work", "Monday")));
	expect(tried.text).toStartWith("v1 · it says: Monday");
	// none lost: each replay that met nothing was sent once more
	expect(new Set(shop.sent.slice(sentBefore)).size).toBe(
		shop.sent.length - sentBefore,
	);
});

test("a server gone for good: the line stops saying why and the line that starts it again; the second time, not that line again", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	serverMoving(shop, { forGood: true });
	const folder = shop.worktree("work", "Monday");
	const first = await shop.tryIt(folder);
	expect(first.text).toContain("v1's server at http://localhost:");
	expect(first.text).toContain("does not answer");
	expect(first.text).toContain("Its server is started again by gbench try");
	expect(first.next).toEqual(["gbench try v1"]);
	const second = await shop.tryIt(folder);
	expect(second.text).toContain(
		"The second line in a row to meet it gone: read its log, then gbench try",
	);
	expect(second.next).toEqual(["gbench show"]);
});

test("C3-3: a server started again at every check stops the line after two restarts, exit 4, with that server's own log and its last lines; nothing sent", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const given = shop.ways.sender;
	if (!given) throw new Error("the shop has no sender");
	const log = join(mkdtempSync(join(tmpdir(), "gbench-restarts-")), "v1.log");
	writeFileSync(
		log,
		"# 2026-12-23T00:00:00.000Z npx @langchain/langgraph-cli dev\nCannot find module '../blocks/examples/classic-icons.typ'\nschemas read in 9 s\n",
	);
	let port = 9000;
	shop.ways.sender = (records, reach) => {
		const inner = given(records, reach);
		return {
			...inner,
			check: async (found, version) => {
				port++;
				const url = `http://localhost:${port}`;
				return {
					...(await inner.check(found, version)),
					served: { url, port, pid: port, reused: false, log },
					connection: { url, headers: {} },
				} as never;
			},
		};
	};
	const sentBefore = shop.sent.length;
	const tried = await shop.tryIt(shop.worktree("work", "Monday"));
	expect(tried.exit).toBe(4);
	expect(tried.text).toContain("v1's server was started 3 times");
	expect(tried.text).toContain(`its log: ${log}`);
	expect(tried.text).toContain("schemas read in 9 s");
	expect(shop.sent.length).toBe(sentBefore);
});

test("IS-4, W-3b, W-5: replays held before their version's server restarts stay counted while the line goes on after it; a line stopped on a server gone, started again, never counts back", async () => {
	const { Overview } = await import("./overview");
	const shop = shopWith({ conversations: 12 });
	await shop.judged(shop.start());
	const given = shop.ways.sender;
	if (!given) throw new Error("the shop has no sender");
	const stage = () => Overview.of(shop.records).experiments[0]?.stage;
	/** The stage's count of v1's replays, read before each replay is sent, across both lines. */
	const counted: number[] = [];
	const readCount = () => {
		const now = stage();
		if (now?.words.startsWith("replaying v1")) counted.push(now.done ?? 0);
	};
	// the first line: its server restarts on another port at the 4th replay, then goes for good at the 9th
	let replays = 0;
	let port = 9000;
	let isRestarted = false;
	let isGone = false;
	shop.ways.sender = (records, reach) => {
		const inner = given(records, reach);
		return {
			...inner,
			check: async (found, version) => {
				if (isGone) port++;
				const url = `http://localhost:${port}`;
				const reused = !isRestarted && !isGone;
				isRestarted = false;
				return {
					...(await inner.check(found, version)),
					served: { url, port, pid: port, reused },
					connection: { url, headers: {} },
				} as never;
			},
			replay: async (target, found, id) => {
				readCount();
				replays++;
				if (replays === 4) {
					port++;
					isRestarted = true;
				}
				if (replays === 9) isGone = true;
				if (isGone || target.connection.url !== `http://localhost:${port}`)
					throw new ReplayEnded(
						{ kind: "unreachable" },
						`v1's server at ${target.connection.url} does not answer: nothing listens there`,
					);
				return inner.replay(target, found, id);
			},
		};
	};
	const folder = shop.worktree("work", "Monday");
	const first = await shop.tryIt(folder);
	expect(first.exit).not.toBe(0);
	const heldAtStop = stage()?.done ?? 0;
	// those held before the restart (3) and after it, all counted, the line stopped short of the whole
	expect(heldAtStop).toBeGreaterThan(3);
	expect(heldAtStop).toBeLessThan(stage()?.of ?? 0);
	expect(stage()?.words).toContain(`${heldAtStop} of ${stage()?.of} replays`);
	const firstLine = counted.length;
	// the second line, on a server that stays up: from where the first left it, only up
	shop.ways.sender = given;
	shop.ways.onReplay = readCount;
	const second = await shop.judged(shop.tryIt(folder));
	expect(second.text).toStartWith("v1 · it says: Monday");
	expect(counted.length).toBeGreaterThan(firstLine);
	expect(counted[firstLine]).toBe(heldAtStop);
	expect(counted).toEqual([...counted].sort((a, b) => a - b));
});

test("V8-1, C3-3: a server up that answers nothing in time stops the line as no progress in its minute lines' words, exit 4, never a failure with a stack nor an internal code", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const given = shop.ways.sender;
	if (!given) throw new Error("the shop has no sender");
	let replays = 0;
	shop.ways.sender = (records, reach) => {
		const inner = given(records, reach);
		return {
			...inner,
			replay: async (target, found, id) => {
				replays++;
				if (replays > 3)
					throw new ReplayEnded(
						{ kind: "unanswered" },
						"/threads: no answer in time (TimeoutError): v1's server is up and answers nothing; its log: C:/h/versions/logs/v1.log",
					);
				return inner.replay(target, found, id);
			},
		};
	};
	const tried = await shop.tryIt(shop.worktree("work", "Monday"));
	expect(tried.exit).toBe(4);
	// C3-3: the minute lines' words, N and K said; the request's own cause and code left to the instance's log
	expect(tried.text).toMatch(
		/^no progress for \d+ min( · its server's log: [^·]+)? · \d+ in flight: v1's server is up and answers nothing; what came in is kept, and gbench try .+ goes on/,
	);
	expect(tried.text).not.toContain("TimeoutError");
	expect(tried.text).not.toContain("the instance's log");
});

test("D4-6: a version stopped mid-replays reads stopped while another line takes over and names no version yet, never under way with a time left", async () => {
	const { Overview } = await import("./overview");
	const { Work } = await import("./work");
	const shop = shopWith();
	await shop.judged(shop.start());
	const given = shop.ways.sender;
	let replays = 0;
	shop.ways.sender = (records, reach) => {
		const inner = given?.(records, reach) as NonNullable<
			ReturnType<NonNullable<typeof given>>
		>;
		return {
			...inner,
			replay: async (target, found, id) => {
				replays++;
				if (replays > 3)
					throw new ReplayEnded(
						{ kind: "unanswered" },
						"/threads: no answer in time (TimeoutError): v1's server is up and answers nothing",
					);
				return inner.replay(target, found, id);
			},
		};
	};
	const stopped = await shop.tryIt(shop.worktree("work", "Monday"));
	expect(stopped.exit).toBe(4);
	const v1Words = () =>
		Overview.of(shop.records).experiments[0]?.versions.find(
			({ name }) => name === "v1",
		)?.stage?.words;
	expect(v1Words()).toMatch(/^replaying v1 · \d+ of 18 replays, stopped$/);
	// the next line, its version not named yet (being made, its server starting)
	let release = () => {};
	const taking = Work.done(
		shop.context,
		"try other",
		() =>
			new Promise((done) => {
				release = () => done({ exit: 0, text: "", next: [] } as never);
			}),
	);
	await Bun.sleep(10);
	expect(Work.isUnderway(shop.records)).toBe(true);
	expect(v1Words()).toMatch(/^replaying v1 · \d+ of 18 replays, stopped$/);
	release();
	await taking;
});
