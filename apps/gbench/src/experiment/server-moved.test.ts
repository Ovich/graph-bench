// A try whose version's server moved (T17): a check may start the server anew on another port, or it may go while the
// line runs; every replay goes to the server as it is now, sent again once where it met none, and a server gone for good
// stops the line with why, never the same line twice for the same cause.
import { expect, setDefaultTimeout, test } from "bun:test";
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
