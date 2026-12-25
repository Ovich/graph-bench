// The step finally seen: whether it uses what is improved is told after one replay a case, its questions come first, and the
// doubt stays until a version has changed it.
import { expect, test } from "bun:test";
import { FILE, shopWith } from "./shop.fixture";

const FIRST = "Monday it comes, thank you";
const AT_FINAL = `${FILE}  at the final step: { better: { facts: Which promises only what the shop can keep? } }\n`;
const unused = () => ({ output: "Your order: see the site", isUsing: false });

test("told once each case ran once, the other replays going on; its question is the verdict's first", async () => {
	const shop = shopWith();
	shop.write(AT_FINAL);
	const told: { line: string; isBeforeTheEnd: boolean }[] = [];
	shop.context.say = (line) => {
		if (line.startsWith("  final step"))
			told.push({ line, isBeforeTheEnd: shop.sent.length < 36 });
	};
	await shop.start();
	const answer = await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday, 10 % off, thank you"), {
			cases: "6",
		}),
	);
	expect(told).toEqual([
		{
			line: "  final step    6 of 6 cases where what write writes reaches send, a script: only its output tells what it uses",
			isBeforeTheEnd: true,
		},
	]);
	expect(answer.text.split("\n")[1]).toBe(
		"  final step    facts (judge): worse · worse 18 · same 0 · better 0 · 18 replays · score −100, interval −100 to −57",
	);
	expect(answer.text).toContain("better        says when");
	expect(answer.text).not.toContain("reaches send");
});

test("no case using it: asked how it gets there, repeated until the file says so or a version changed it", async () => {
	const shop = shopWith();
	shop.ways.sendOf = unused;
	await shop.start();
	const asks = "0 of 6 cases where what write writes reaches send";
	const worktree = shop.worktree("a", FIRST);
	const tried = await shop.judged(shop.tryIt(worktree, { cases: "6" }));
	expect(tried.exit).toBe(0);
	expect(tried.text).toContain(asks);
	expect(tried.text).toContain("how it gets there: <one line>");
	// the line asks nothing of any version: taken as it is, nothing sent or judged again
	shop.write(`${FILE}  how it gets there: it picks the template\n`);
	const sent = shop.sent.length;
	const again = await shop.tryIt(worktree);
	expect(again.exit).toBe(0);
	expect(again.text).toContain(
		`${asks}, and no version has changed send yet: the file says: it picks the template`,
	);
	expect(shop.sent).toHaveLength(sent);
	shop.ways.sendOf = (reply) => ({
		...unused(),
		output: reply.startsWith("Monday, sorry") ? "the other template" : "it",
	});
	const other = await shop.judged(
		shop.tryIt(shop.worktree("b", "Monday, sorry")),
	);
	expect(other.text).not.toContain("reaches send");
});

test("with no final step none of this: replays stop at the step worked on", async () => {
	const shop = shopWith();
	shop.write(FILE.replace("  final: shop/send\n", ""));
	await shop.start();
	const tried = await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	expect(tried.text).not.toContain("final step");
	const { through, nodes } =
		shop.records.samples.get(shop.sent[0] as string) ?? {};
	expect(through).toBeUndefined();
	expect(nodes?.map(({ node }) => node)).toEqual(["write"]);
});
