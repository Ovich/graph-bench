// How many replays are out together: a version never tried sends one first, for what its calls say of models and prices;
// one that answered already sends none ahead, and more go at once as they come back clean.
import { expect, test } from "bun:test";
import { shopWith } from "./shop.fixture";

/** Each replay as it is sent: its version, and how many were out with it. */
function outSeen(shop: ReturnType<typeof shopWith>) {
	const seen: { version: string; out: number; back: number }[] = [];
	let out = 0;
	let back = 0;
	const given = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = given?.(records, reach);
		if (!sender) throw new Error("the shop has its sender");
		return {
			...sender,
			replay: async (...args) => {
				seen.push({
					version: args[2].split("/").at(-2) ?? "",
					out: ++out,
					back,
				});
				try {
					await Bun.sleep(10);
					return await sender.replay(...args);
				} finally {
					out--;
					back++;
				}
			},
		};
	};
	return seen;
}

test("the original's first and a new version's go together, the others once both are back; the original's known, the next version's goes alone, then up to 8 at once", async () => {
	const shop = shopWith();
	const seen = outSeen(shop);
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	expect(seen.slice(0, 2).map(({ version }) => version)).toEqual([
		"original",
		"v1",
	]);
	expect(seen[2]?.back).toBe(2);
	expect(Math.max(...seen.map(({ out }) => out))).toBe(8);
	const first = seen.splice(0);
	expect(first).toHaveLength(36);

	await shop.judged(shop.tryIt(shop.worktree("b", "it comes Monday")));
	expect(new Set(seen.map(({ version }) => version))).toEqual(new Set(["v2"]));
	expect(seen[1]).toMatchObject({ out: 1, back: 37 });
});

test("a line typed again on what already answered sends none ahead", async () => {
	const shop = shopWith();
	const seen = outSeen(shop);
	await shop.start();
	const worktree = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(worktree, { cases: "2" }));
	seen.splice(0);
	await shop.judged(shop.tryIt(worktree, { cases: "all" }));
	expect(seen.slice(0, 4).map(({ out }) => out)).toEqual([1, 2, 3, 4]);
});
