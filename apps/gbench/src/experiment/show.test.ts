// `show`: where an experiment stands, a version's verdict, one case whole, two versions side by side; a version of an earlier
// experiment too, and experiments from before the file.
import { expect, setDefaultTimeout, test } from "bun:test";
import type { VerbRequest } from "@graph-bench/contracts";
import type { SampleRecord } from "../records";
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
	// served by a bench, an answer ends with the place the person opens
	shop.context.pageUrl = "http://localhost:47100/";
	expect(show(shop, "v3").text).toMatch(
		/page {10}http:\/\/localhost:47100\/#exp:1\/compare:\d+$/,
	);
	expect(show(shop, `v3/${shop.cases()[0]}`).text).toMatch(
		/page {10}http:\/\/localhost:47100\/#exp:1\/compare:\d+\/p\d+$/,
	);
	shop.context.pageUrl = undefined;
	expect(verdict.next[0]).toMatch(/^gbench show v3\/r\d+$/);
	const [name = ""] = shop.cases();
	const one = show(shop, `v3/${name}`);
	expect(one.text).toContain(`v3/${name} · replay 1 of 3`);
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
	expect(show(shop, "v3/r99")).toMatchObject({
		exit: 2,
		next: ["gbench show v3"],
	});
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

test("a version of an experiment that ended is still shown, by its own questions; one from before the file reads as ended", async () => {
	const shop = await shopWithTwo();
	shop.write(
		FILE.replace("work_on: shop/write", "work_on: shop/write").replace(
			"{ recording: 1 }",
			`{ threads: [${Array.from({ length: 12 }, (_, n) => `thread-${n + 1}`).join(", ")}] }`,
		),
	);
	await shop.judged(shop.start());
	expect(isExperimentAddress(shop.records, "v3")).toBe(true);
	expect(isExperimentAddress(shop.records, "shop/r1")).toBe(false);
	expect(show(shop, "v3").text).toContain("worse         says when");
	expect(show(shop, "exp:1").text).toStartWith("exp:1 ended: ");
	shop.records.experiments.add("Warmer?", {
		cases: { tuning: "t" },
		versions: ["original", "v2"],
	} as never);
	shop.records.versions.put({
		...(shop.records.versions.get("v2") as never as object),
		name: "older",
	} as never);
	const replay = shop.records.samples.get(shop.sent[0] as string);
	for (const [k, failed] of [
		["1", undefined],
		["2", "it broke"],
	] as const)
		shop.records.samples.add({
			...(replay as NonNullable<typeof replay>),
			id: `scratch/r1/alone/${k}`,
			caseName: "r1",
			version: "alone",
			...(failed ? { failed } : {}),
		});
	// replays no experiment holds, made on their own before the file: they are there, and each is read
	const alone = show(shop, "alone");
	expect(alone.exit).toBe(0);
	expect(alone.text).toContain(
		"no experiment holds it, so no verdict: 2 replays of it are kept",
	);
	expect(alone.next).toEqual(["gbench show alone/r1"]);
	expect(show(shop, "alone/r1").text).toContain(
		"alone/r1 · replay 1 of 2\n  write",
	);
	expect(show(shop, "alone/r1/2").text).toContain("failed: it broke");
	// asked beside another, which nobody judged it with: said, and how each is read
	expect(show(shop, "alone", { against: "v2" })).toMatchObject({
		exit: 2,
		text: "no comparison of alone and v2; the replays of each are read case by case",
		next: [
			"gbench show alone/r1",
			expect.stringMatching(/^gbench show v2\/r\d+$/),
		],
	});
	expect(show(shop, "older")).toMatchObject({
		exit: 2,
		text: "older was tried in no experiment, and no replay of it is kept",
		next: ["gbench show"],
	});
	const older = show(shop, "exp:3");
	expect(older.text).toStartWith(
		"exp:3 (from before an experiment was a file): Warmer?",
	);
	// its replays are kept, and each is read by the version's name
	const sample = shop.records.samples.get("exp:1/r1/original/1");
	shop.records.samples.add({
		...(sample ??
			(shop.records.samples.get(shop.sent[0] ?? "") as SampleRecord)),
		id: "exp:3/r1/older/1",
		caseName: "r1",
		version: "older",
	});
	shop.records.experiments.hold(3, {
		caseName: "r1",
		version: "older",
		k: 1,
		sampleId: "exp:3/r1/older/1",
	});
	const kept = show(shop, "older");
	expect(kept.exit).toBe(0);
	expect(kept.text).toContain(
		"of exp:3, from before an experiment was a file\n  1 replay kept; one is read with gbench show older/r1\n  no verdict",
	);
	expect(kept.next).toEqual(["gbench show older/r1"]);
	expect(show(shop, "older/r1").text).toContain("thank you, it comes Monday");
	expect(older.next).toHaveLength(1);
	expect(show(shop, "exp:9")).toMatchObject({ exit: 2, text: "no exp:9" });
});
