// runs-cases-waves#D36: before a first version the page says when only the person can move it: a budget, with what the
// original's replays would cost, told from what the bench holds already.
import { Database } from "bun:sqlite";
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { setDailyBudget } from "../cost/daily-budget";
import { Halts } from "./halts";
import { Overview } from "./overview";
import { type Shop, type ShopMade, shopWith } from "./shop.fixture";

// git runs several times a version
setDefaultTimeout(60_000);

const open: Shop[] = [];
const shopOf = (made?: ShopMade) => {
	const shop = shopWith(made);
	open.push(shop);
	return shop;
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

const yourTurn = ({ records }: Shop) =>
	Overview.of(records).experiments[0]?.yourTurn;
const capAt = (
	{ records }: Shop,
	dollars: number,
	at = "2026-12-19T11:00:00Z",
) => setDailyBudget(records, dollars, "go on", at);

test("no budget set: how many cases wait for one and what their replays cost, three each; set, it is nobody's turn", async () => {
	const shop = shopOf({ conversations: 4, dollars: 0 });
	await shop.start();
	const turn = yourTurn(shop);
	expect(turn).toMatchObject({ kind: "budget", cases: 4 });
	const { dollars = 0 } = turn as { dollars?: number };
	expect(dollars).toBeGreaterThan(0);
	expect(turn).not.toHaveProperty("isSpent");
	capAt(shop, 50);
	expect(yourTurn(shop)).toBeUndefined();
});

test("a line the budget refuses: more is the person's to give, for the cases still to replay, until it is given", async () => {
	const shop = shopOf({ conversations: 4 });
	await shop.start();
	await shop.judged(shop.tryIt("original", { cases: "2" }));
	expect(yourTurn(shop)).toBeUndefined();

	capAt(shop, 0.1);
	const refused = await shop.tryIt("original", { cases: "4" });
	expect(refused.exit).not.toBe(0);
	Halts.note(shop.records, "try", refused);
	const turn = yourTurn(shop);
	expect(turn).toMatchObject({ kind: "budget", cases: 2, isSpent: true });
	expect((turn as { dollars: number }).dollars).toBeGreaterThan(0);

	capAt(shop, 50, new Date(Date.now() + 1_000).toISOString());
	expect(yourTurn(shop)).toBeUndefined();
});

test("a model with no price: the budget is asked for, no figure said", async () => {
	const shop = shopOf({ conversations: 2, dollars: 0 });
	shop.reopened((file) => {
		const database = new Database(file);
		database.run("UPDATE calls SET model = 'priced-nowhere'");
		database.close();
	});
	await shop.start();
	expect(yourTurn(shop)).toEqual({ kind: "budget", cases: 2 });
});

test("the first version's line refused for want of a budget, the original judged: the stop is the experiment's, none of it the original's; the person's until a budget is given", async () => {
	const shop = shopOf({ conversations: 2 });
	await shop.start();
	await shop.judged(shop.tryIt("original", { cases: "2" }));
	capAt(shop, 0.01);
	const refused = await shop.tryIt(
		shop.worktree("a", "Monday it comes, thank you"),
	);
	Halts.note(shop.records, "try", refused);
	const experiment = () => Overview.of(shop.records).experiments[0];
	expect(experiment()?.nextToCome).toBe("v1");
	expect(experiment()?.stage?.halt).toMatchObject({
		who: "person",
		next: expect.stringMatching(/budget --extend \d/),
	});
	expect(experiment()?.versions.map(({ stage }) => stage?.halt)).toEqual([
		undefined,
	]);
	capAt(shop, 50, new Date(Date.now() + 1_000).toISOString());
	expect(experiment()?.stage?.halt?.who).toBe("agent");
});

test("a version joined, or the experiment ended: no turn is said", async () => {
	const shop = shopOf({ conversations: 6 });
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	shop.records.meta.set("daily_budget", "");
	expect(yourTurn(shop)).toBeUndefined();
	await shop.finish();
	expect(yourTurn(shop)).toBeUndefined();
});
