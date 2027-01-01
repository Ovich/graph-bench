// A judged case whose line is taken out of the file counts nowhere, and is never dropped in silence: what is left was
// chosen after the verdict (runs-page, Cases are named).
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Compare } from "../compare";
import { Overview } from "./reading/overview";
import { listOf, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(60_000);

const FIRST = "Monday it comes, thank you";
const TAKEN_OUT = "2 judged cases taken out of the list: r2, r5";
const BY_CHANCE = "that is no better would read like this";

const open: Shop[] = [];
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

const shown = (shop: Shop, ...args: string[]) =>
	showExperiment(shop.context, {
		verb: "show",
		args,
		flags: {},
		folder: shop.folder,
	});

/** v1 judged on eight cases, two of them then taken out of the file. */
const withTwoTakenOut = async (reply = FIRST) => {
	const shop = shopWith({ conversations: 8 });
	open.push(shop);
	const whole = readFileSync(shop.path, "utf8");
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", reply), { cases: "all" }));
	const before = shown(shop, "v1").text;
	const names = ["r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"];
	const rest = names.filter((name) => name !== "r2" && name !== "r5");
	shop.write(whole.replace(listOf(names), listOf(rest)));
	return { shop, whole, before, started: await shop.start() };
};

test("judged cases taken out are named by start, show, a verdict and the report, which no longer says how often chance reads so", async () => {
	const { shop, before, started } = await withTwoTakenOut();
	expect(before).toContain(BY_CHANCE);
	expect(started.text).toContain(`\n  v1: ${TAKEN_OUT}\n`);
	expect(shown(shop).text).toMatch(
		new RegExp(`\n {2}v1 · .*better says when.* · ${TAKEN_OUT}`),
	);
	const verdict = shown(shop, "v1").text;
	expect(verdict).toContain(`\n  cases         ${TAKEN_OUT}\n`);
	expect(verdict).not.toContain(BY_CHANCE);
	const version = Overview.of(shop.records).experiments[0]?.versions.at(-1);
	expect(version?.judgedTakenOut).toEqual(["r2", "r5"]);
	const state = Compare.stateOf(shop.records, version?.result ?? 0);
	expect(state).toMatchObject({ cases: 6, judgedTakenOut: ["r2", "r5"] });
	expect(state).not.toHaveProperty("byChance");

	const finished = await shop.finish();
	const { report = "" } = finished.data as { report?: string };
	for (const text of [finished.text, readFileSync(report, "utf8")])
		expect(text).toMatch(
			new RegExp(`v1 · .*better says when.* · on 6 cases.* · ${TAKEN_OUT}`),
		);
});

test("what no version was better on is said of the cases left, never of all there were", async () => {
	const { shop } = await withTwoTakenOut("late");
	const { text } = await shop.finish();
	expect(text).toContain("\n  not better on the cases left: says when\n");
	expect(text).not.toContain("never better");
});

test("compared anew on the cases left, they are still told; their lines back, nothing is", async () => {
	const { shop, whole } = await withTwoTakenOut();
	await shop.judged(shop.tryIt("v1", { replays: "4" }));
	const { records } = shop;
	const ofV1 = records.comparisons
		.of(1)
		.filter(({ setup }) => setup.b === "v1");
	expect(ofV1.length).toBeGreaterThan(1);
	const [newest] = Overview.of(records).experiments;
	expect(newest?.versions.at(-1)?.judgedTakenOut).toEqual(["r2", "r5"]);
	expect(shown(shop, "v1").text).toContain(TAKEN_OUT);
	shop.write(whole);
	expect((await shop.start()).text).not.toContain("taken out");
	expect(shown(shop, "v1").text).toContain(BY_CHANCE);
});

test("a replay of a case taken out is said to be there, set aside", async () => {
	const { shop } = await withTwoTakenOut();
	for (const address of ["v1/r2", "v1/r2/1"]) {
		const { text, exit } = shown(shop, address);
		expect(exit).toBe(2);
		expect(text).toBe(
			"v1 has 3 replays of r2, set aside since the case was taken out of the list: with its line back in experiment.yaml they count again",
		);
	}
	expect(shown(shop, "v1/r99").text).toStartWith("v1 has no replay of r99");
});
