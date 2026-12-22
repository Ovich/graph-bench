// `show`: where an experiment stands, a version's verdict, one case whole, two versions side by side; a version of an earlier
// experiment too.
import { expect, setDefaultTimeout, test } from "bun:test";
import type { VerbRequest } from "@graph-bench/contracts";
import type { VersionRecord } from "../records";
import { FILE, type Shop, shopWith } from "./shop.fixture";
import { isExperimentAddress, showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(20_000);

const show = (shop: Shop, address?: string, flags: VerbRequest["flags"] = {}) =>
	showExperiment(shop.context, {
		verb: "show",
		args: address ? [address] : [],
		flags,
		folder: shop.folder,
	});

const MORE_KIND = "thank you, sorry, it comes Monday";

async function shopWithTwo() {
	const shop = shopWith();
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	await shop.judged(shop.tryIt(shop.worktree("b", "it comes")));
	return shop;
}

test("the goal, each version with one word a question, what was sent and what is left; while a line runs, what it does", async () => {
	const none = shopWith();
	expect(show(none)).toMatchObject({
		exit: 2,
		text: "no experiment yet",
		next: ["gbench start --help"],
	});
	const shop = await shopWithTwo();
	const answer = show(shop);
	expect(answer.text.split("\n")).toEqual([
		"exp:1 running: Customers learn when their order arrives",
		"  works on shop/write, 6 cases, 6 held back",
		"  asks says when, kind, length",
		"  v2 · it says: Monday it comes, thank you · better says when · no loss seen kind, length",
		"  v3 · it says: it comes · worse says when, kind · no loss seen length",
		"  54 replays · $0.54 · left $49.46",
	]);
	expect(answer.next).toEqual(["gbench show v3"]);
	const waits: string[] = [];
	shop.ways.onReplay = () => {
		waits.push(show(shop).text.split("\n").at(-1) ?? "");
	};
	await shop.judged(shop.tryIt(shop.worktree("c", MORE_KIND)));
	expect(waits[0]).toStartWith("  now: ");
});

test("a version's verdict again, and one case: both outputs, what each judge chose and why, the model's raw answer", async () => {
	const shop = await shopWithTwo();
	const verdict = show(shop, "v3");
	expect(verdict.text).toContain("worse         says when: 6 of 6 cases down");
	// served by a bench, an answer carries the place the person opens
	shop.context.pageUrl = "http://localhost:47100/";
	expect(show(shop, "v3").page).toMatch(
		/^http:\/\/localhost:47100\/#exp:1\/compare:\d+$/,
	);
	expect(show(shop, `v3/${shop.cases()[0]}`).page).toMatch(
		/^http:\/\/localhost:47100\/#exp:1\/compare:\d+\/p\d+$/,
	);
	shop.context.pageUrl = undefined;
	expect(verdict.next[0]).toMatch(/^gbench show v3\/r\d+$/);
	const [name = ""] = shop.cases();
	const one = show(shop, `v3/${name}`);
	// T54: where each sample was made
	expect(one.text).toMatch(
		new RegExp(
			`v3/${name} · replay 1 of 3 · replayed in try \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d`,
		),
	);
	expect(show(shop, `original/${name}`).text).toContain(
		`original/${name} · replay 1 of 3 · from start `,
	);
	expect(one.text).toContain("says when: original · by rule");
	expect(one.text).toContain(
		"length: original passes (6 words, 2-12 asked) · v3 passes (3 words, 2-12 asked)",
	);
	expect(one.text).toContain(
		"\n  original\n    thank you, it comes Monday (1)\n  v3\n    it comes (1)\n  original at send\n    thank you, it comes Monday (1), the shop\n  v3 at send\n    it comes (1), the shop\n  call 1 write · claude-haiku-5-5 ",
	);
	expect(one.next).toEqual(["gbench try ../b", "gbench show v3"]);
	expect(one.data).toHaveProperty("sample.calls");
	expect(show(shop, `v3/${name}/2`).text).toContain("replay 2 of 3");
	const none = show(shop, "v3/r99");
	expect(none).toMatchObject({ exit: 2, next: ["gbench show v3"] });
	expect(none.text).toMatch(/^v3 has no replay of r99; its cases: r\d+, r\d+/);
});

test("two versions side by side: judged against each other where one was built on the other, else each against the original", async () => {
	const shop = await shopWithTwo();
	const apart = show(shop, "v3", { against: "v2" });
	expect(apart.text.split("\n")).toEqual([
		"v3 against v2, each judged against the original alone",
		"  says when: v3 worse · v2 better",
		"  kind: v3 worse · v2 no loss seen",
		"  length: v3 no loss seen · v2 no loss seen",
	]);
	await shop.judged(shop.tryIt(shop.worktree("c", "Monday", "a")));
	expect(show(shop, "v4", { against: "v2" }).text).toContain(
		"v4 against v2\n  says when: can't tell\n  kind: worse",
	);
	expect(show(shop, "v4", { against: "v9" }).exit).toBe(0);
});

test("a version of an experiment that ended is still shown, by its own questions; one tried in none is said so", async () => {
	const shop = await shopWithTwo();
	shop.write(
		FILE.replace("work_on: shop/write", "work_on: shop/write").replace(
			"{ from: recording:1 }",
			`{ from: [${Array.from({ length: 12 }, (_, n) => `thread:thread-${n + 1}`).join(", ")}] }`,
		),
	);
	await shop.judged(shop.start());
	expect(isExperimentAddress(shop.records, "v3")).toBe(true);
	expect(isExperimentAddress(shop.records, "shop/r1")).toBe(false);
	expect(show(shop, "v3").text).toContain("worse         says when");
	expect(show(shop, "exp:1").text).toStartWith("exp:1 ended: ");
	expect(show(shop, "exp:9")).toMatchObject({ exit: 2, text: "no exp:9" });
	// made, and stopped before it was tried
	const held = shop.records.versions.get("v2") as VersionRecord;
	shop.records.versions.put({ ...held, name: "v4" });
	expect(isExperimentAddress(shop.records, "v4")).toBe(true);
	expect(show(shop, "v4")).toMatchObject({
		exit: 2,
		text: "v4 was tried in no experiment",
		next: ["gbench show"],
	});
});
