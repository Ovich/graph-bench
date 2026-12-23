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
	// --full: read worse whole, not stopped once better is out of reach
	await shop.judged(shop.tryIt(shop.worktree("b", "it comes"), { full: true }));
	return shop;
}

test("the goal, each version with one word a question, what was sent and what is left; while a line runs, what it does", async () => {
	const none = shopWith();
	// C3 #14: a plain read with nothing to read is no refusal
	expect(show(none)).toMatchObject({
		exit: 0,
		text: "no experiment yet",
		next: ["gbench start --help"],
	});
	const shop = await shopWithTwo();
	const answer = show(shop);
	// T149: each stage's time, its words held apart from the clock that made it
	const untimed = answer.text
		.replace(
			/ · (under a minute|\d+ min|\d+ h( \d+ min)?) · from \d\d:\d\d/g,
			" · <took> · from <hh:mm>",
		)
		// SQ6: each round's lines, timed alike
		.replace(
			/round started \d\d:\d\d · (under a minute|\d+ min|\d+ h( \d+ min)?)/g,
			"round started <hh:mm> · <took>",
		)
		.replace(/ · \d\d:\d\d–\d\d:\d\d/g, " · <hh:mm>–<hh:mm>")
		.split("\n");
	expect(untimed).toEqual([
		// SQ6: the confirmations the conversations held back still allow, on the experiment line (sequential-testing §3.6)
		"exp:1 running: Customers learn when their order arrives · confirmations left: 1",
		"  works on shop/write, 6 conversations, 6 held back",
		"  asks says when, kind, length",
		"  v1 · it says: Monday it comes, thank you · better says when · no loss seen kind, length",
		"  v2 · it says: it comes · worse says when, kind · no loss seen length",
		// each version's round in waves (sequential-testing §3.6)
		"  v1 · round started <hh:mm> · <took>",
		"    quick look · 6 conversations · 6 replays · 24 judgments · won 6 of 6 · <hh:mm>–<hh:mm>",
		"    wave 1 · 3 conversations · 6 replays · 24 judgments · won 3 of 3 · <hh:mm>–<hh:mm>",
		"    wave 2 · 3 conversations · 6 replays · 24 judgments · won 3 of 3 · <hh:mm>–<hh:mm>",
		"  v2 · round started <hh:mm> · <took>",
		"    quick look · 6 conversations · 6 replays · 24 judgments · not won: 6 of 6 judged · <hh:mm>–<hh:mm>",
		"    wave 1 · 3 conversations · 6 replays · 24 judgments · not won: 3 of 3 judged · <hh:mm>–<hh:mm>",
		"    wave 2 · 3 conversations · 6 replays · 24 judgments · not won: 3 of 3 judged · <hh:mm>–<hh:mm>",
		"    --full: no early stop; better was out of reach after the quick look",
		"  54 replays · $0.54 · left $49.46",
		"  original replays · done · <took> · from <hh:mm>",
		"  v2 replays · done · <took> · from <hh:mm>",
		"  judging · done · <took> · from <hh:mm>",
	]);
	expect(answer.next).toEqual(["gbench show v2"]);
	const waits: string[] = [];
	shop.ways.onReplay = () => {
		waits.push(show(shop).text.split("\n").at(-1) ?? "");
	};
	await shop.judged(shop.tryIt(shop.worktree("c", MORE_KIND)));
	expect(waits[0]).toStartWith("  now: ");
});

test("a version's verdict again, and one case: both outputs, what each judge chose and why, the model's raw answer", async () => {
	const shop = await shopWithTwo();
	const verdict = show(shop, "v2");
	expect(verdict.text).toContain("worse         says when: 6 of 6 cases down");
	// served by a bench, an answer carries the place the person opens
	shop.context.pageUrl = "http://localhost:47100/";
	expect(show(shop, "v2").page).toMatch(
		/^http:\/\/localhost:47100\/#exp:1\/compare:\d+$/,
	);
	expect(show(shop, `v2/${shop.cases()[0]}`).page).toMatch(
		/^http:\/\/localhost:47100\/#exp:1\/compare:\d+\/p\d+$/,
	);
	shop.context.pageUrl = undefined;
	expect(verdict.next[0]).toMatch(/^gbench show v2\/r\d+$/);
	const [name = ""] = shop.cases();
	const one = show(shop, `v2/${name}`);
	// T54: where each sample was made
	expect(one.text).toMatch(
		new RegExp(
			`v2/${name} · turn \\d+ · "[^"]*" · replay 1 of 3 · replayed in try \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d`,
		),
	);
	// sequential-testing #D17: its business-case label beside its name
	expect(show(shop, `original/${name}`).text).toContain(
		`original/${name} · turn 1 · "question of ${name}" · replay 1 of 3 · from start `,
	);
	expect(one.text).toContain("says when: original · by rule");
	expect(one.text).toContain(
		"length: original passes (6 words, 2-12 asked) · v2 passes (3 words, 2-12 asked)",
	);
	expect(one.text).toContain(
		"\n  original\n    thank you, it comes Monday (1)\n  v2\n    it comes (1)\n  original at send\n    thank you, it comes Monday (1), the shop\n  v2 at send\n    it comes (1), the shop\n  call 1 write · claude-haiku-5-5 ",
	);
	expect(one.next).toEqual(["gbench try ../b", "gbench show v2"]);
	expect(one.data).toHaveProperty("sample.calls");
	expect(show(shop, `v2/${name}/2`).text).toContain("replay 2 of 3");
	// T122: a case not there is answered with the one meant, its line the next
	const none = show(shop, "v2/r99");
	expect(none).toMatchObject({ exit: 2, next: ["gbench show v2/r9"] });
	expect(none.text).toMatch(
		/^v2 has no replay of r99: did you mean r9\?; its cases: r\d+, r\d+/,
	);
});

test("two versions side by side: judged against each other where one was built on the other, else each against the original", async () => {
	const shop = await shopWithTwo();
	const apart = show(shop, "v2", { against: "v1" });
	expect(apart.text.split("\n")).toEqual([
		"v2 against v1, each judged against the original alone",
		"  says when: v2 worse · v1 better",
		"  kind: v2 worse · v1 no loss seen",
		"  length: v2 no loss seen · v1 no loss seen",
	]);
	await shop.judged(shop.tryIt(shop.worktree("c", "Monday", "a")));
	expect(show(shop, "v3", { against: "v1" }).text).toContain(
		"v3 against v1\n  says when: can't tell\n  kind: worse",
	);
	expect(show(shop, "v3", { against: "v8" }).exit).toBe(0);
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
	expect(isExperimentAddress(shop.records, "v2")).toBe(true);
	expect(isExperimentAddress(shop.records, "shop/r1")).toBe(false);
	expect(show(shop, "v2").text).toContain("worse         says when");
	expect(show(shop, "exp:1").text).toStartWith("exp:1 ended: ");
	expect(show(shop, "exp:9")).toMatchObject({ exit: 2, text: "no exp:9" });
	// made, and stopped before it was tried
	const held = shop.records.versions.get("v1") as VersionRecord;
	shop.records.versions.put({ ...held, name: "v3" });
	expect(isExperimentAddress(shop.records, "v3")).toBe(true);
	expect(show(shop, "v3")).toMatchObject({
		exit: 2,
		text: "v3 was tried in no experiment",
		next: ["gbench show"],
	});
});

test("V5-m1: show exp:<n> says its judge files waiting and gbench judge, in the brief's words (one source)", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const trying = shop.tryIt(shop.worktree("a", "Monday it comes, thank you"));
	let lines: string[] = [];
	for (
		let tries = 0;
		tries < 200 && !lines.some((each) => each.includes("judge file"));
		tries++
	) {
		await Bun.sleep(10);
		lines = show(shop, "exp:1").text.split("\n");
	}
	const answer = show(shop, "exp:1");
	expect(answer.text).toMatch(
		/\n {2}\d+ judge files? waiting: gbench judge(\n|$)/,
	);
	expect(answer.next[0]).toBe("gbench judge");
	await shop.judged(trying);
	expect(show(shop, "exp:1").text).not.toContain("judge file");
});

test("SQ14: show <version> --not-won: its cases not won on the main question, lowest first, each lost on how many pairs; none, said so", async () => {
	const shop = await shopWithTwo();
	const lost = show(shop, "v2", { "not-won": true });
	expect(lost.exit).toBe(0);
	const lines = lost.text.split("\n");
	// v2 is worse on says when, every case down: each of the 6 worked cases, its delta, its 3 pairs all lost
	expect(lines).toHaveLength(6);
	for (const line of lines)
		expect(line).toMatch(/^r\d+ · .+ · −1 · lost 3 of 3$/);
	const [first] = lines[0]?.split(" · ") ?? [];
	expect(lost.next).toEqual([`gbench show v2/${first}`]);
	expect(lost.data).toMatchObject({
		notWon: expect.arrayContaining([
			{ case: first, label: expect.any(String), delta: -1, lost: 3, of: 3 },
		]),
	});
	// v1 better on says when, every case won
	expect(show(shop, "v1", { "not-won": true })).toMatchObject({
		exit: 0,
		text: "v1 won every case judged",
		next: ["gbench show v1"],
	});
});
