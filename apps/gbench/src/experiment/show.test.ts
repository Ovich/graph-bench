// `show`: where an experiment stands, a version's verdict, one case whole, two versions side by side; a version of an earlier
// experiment too.
import { expect, setDefaultTimeout, test } from "bun:test";
import type { VerbRequest } from "@graph-bench/contracts";
import type { VersionRecord } from "../records";
import { Halts } from "./halts";
import { Overview } from "./reading/overview";
import { type Shop, shopWith } from "./shop.fixture";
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
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	await shop.judged(shop.tryIt(shop.worktree("b", "it comes")));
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
		.split("\n");
	expect(untimed).toEqual([
		// V8-9, D5-1: no line at work, nothing left stopped: idle, never running
		"exp:1 idle: Customers learn when their order arrives",
		"  works on shop/write, 6 of 12 cases",
		"  asks says when, kind, length",
		"  v1 · it says: Monday it comes, thank you · better says when · same kind, length · partial · 6 of 12 cases",
		"  v2 · it says: it comes · worse says when, kind · same length · partial · 6 of 12 cases",
		"  54 replays · $0.54 · left today $49.45",
		"  original replays · done · <took> · from <hh:mm>",
		"  v2 replays · done · <took> · from <hh:mm>",
		"  judging · done · <took> · from <hh:mm>",
		// V8-9: running, no line at work
		"  now: nothing under way",
	]);
	expect(answer.next).toEqual(["gbench show v2"]);
	const waits: string[] = [];
	shop.ways.onReplay = () => {
		waits.push(show(shop).text.split("\n").at(-1) ?? "");
	};
	await shop.judged(shop.tryIt(shop.worktree("c", MORE_KIND)));
	expect(waits[0]).toStartWith("  now: ");
});

test("V8-9, D5-1: a line ended short of its stage, nothing at work: show heads stopped as the page's stage says it, never running, and purge --versions goes; while a line works, running, and it is refused", async () => {
	const { Overview } = await import("./reading/overview");
	const { Work } = await import("./work");
	const { purgeVerb } = await import("../instance/purge-verb");
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes")));
	const pageWords = () =>
		Overview.of(shop.records).experiments[0]?.stage?.words ?? "";
	// its stage all in: nothing left stopped, and nothing runs
	expect(pageWords()).toBe("v1 judged");
	expect(show(shop).text.split("\n")[0]).toBe(
		"exp:1 idle: Customers learn when their order arrives",
	);
	// the line ends with its judge files waiting, nobody judging: its stage stopped short
	shop.ways.wait = { pollMs: 5, takenMs: 300, answerMs: 60_000 };
	await shop.tryIt(shop.worktree("c", "it comes Monday"));
	expect(pageWords()).toEndWith(", stopped");
	expect(show(shop).text.split("\n")[0]).toBe(
		"exp:1 stopped: Customers learn when their order arrives",
	);
	expect(Overview.briefLines(shop.records).join("\n")).toContain(
		"experiment exp:1 stopped: ",
	);
	const purgeVersions = () =>
		purgeVerb(shop.context, {
			verb: "purge",
			args: [],
			flags: { versions: true },
			folder: shop.folder,
		});
	expect((await purgeVersions()).exit).toBe(0);
	let release = () => {};
	const working = Work.done(
		shop.context,
		"gbench try ../d",
		() =>
			new Promise((done) => {
				release = () => done({ exit: 0, text: "", next: [] } as never);
			}),
	);
	try {
		await Bun.sleep(0);
		expect(show(shop).text.split("\n")[0]).toStartWith("exp:1 running: ");
		const refused = await purgeVersions();
		expect(refused.exit).toBe(2);
		expect(refused.text).toContain("end it first");
	} finally {
		release();
		await working;
	}
});

test("a version's verdict again, and one case: both outputs, what each judge chose and why, the line for the model's raw answer", async () => {
	const shop = await shopWithTwo();
	const verdict = show(shop, "v2");
	expect(verdict.text).toContain(
		"worse         says when (judge): worse 18 · same 0 · better 0 · 18 replays",
	);
	// each case with what it did worse on, as the page lists them
	expect(verdict.text).toMatch(
		/\n {4}r\d+ +↓ ↓ ↓ .*\n(?:.*\n)* {2}why lost\n {4}1 says when\n {6}r\d+\/1 +original won \([AB]\): "/,
	);
	// served by a bench, an answer carries the place the person opens
	shop.context.pageUrl = "http://localhost:47100/";
	expect(show(shop, "v2").page).toMatch(
		/^http:\/\/localhost:47100\/#exp:1\/compare:\d+$/,
	);
	expect(show(shop, `v2/${shop.cases()[0]}`).page).toMatch(
		/^http:\/\/localhost:47100\/#exp:1\/compare:\d+\/p\d+$/,
	);
	shop.context.pageUrl = undefined;
	expect(verdict.next[0]).toBe("gbench show v2/r1");
	const [name = ""] = shop.cases();
	const one = show(shop, `v2/${name}`);
	// T54: where each sample was made
	expect(one.text).toMatch(
		new RegExp(
			`v2/${name} · replay 1 of 3 · replayed in try \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d`,
		),
	);
	expect(show(shop, `original/${name}`).text).toContain(
		`original/${name} · replay 1 of 3 · replayed in try `,
	);
	expect(one.text).toMatch(
		// which way round each judge was shown them is by lot
		/says when: original · reasoning: A = (?:v2, B = original|original, B = v2): "by rule" · A = (?:v2, B = original|original, B = v2): "by rule"\n/,
	);
	expect(one.text).toContain(
		"length: original passes (found: 6 words, 2-12 asked) · v2 passes (found: 3 words, 2-12 asked)",
	);
	expect(one.text).toContain(
		"\n  original\n    thank you, it comes Monday (1)\n  v2\n    it comes (1)\n  original at send\n    thank you, it comes Monday (1), the shop\n  v2 at send\n    it comes (1), the shop\n  1 call of v2, answered beside original's: gbench show v2/r1/1 --calls all",
	);
	expect(one.next).toEqual(["gbench try ../b", "gbench show v2"]);
	expect(one.data).toHaveProperty("sample.calls");
	expect(show(shop, `v2/${name}/2`).text).toContain("replay 2 of 3");
	// T122: a case not there is answered with the one meant, its line the next
	const none = show(shop, "v2/r66");
	expect(none).toMatchObject({ exit: 2, next: ["gbench show v2/r6"] });
	expect(none.text).toMatch(
		/^v2 has no replay of r66: did you mean r6\?; its cases: r\d+, r\d+/,
	);
});

test("two versions side by side: judged against each other where a try asked it, else each against the original", async () => {
	const shop = await shopWithTwo();
	const apart = show(shop, "v2", { against: "v1" });
	expect(apart.text.split("\n")).toEqual([
		"v2 against v1, each judged against the original alone",
		"  says when (judge): v2 worse · v1 better",
		"  kind (judge): v2 worse · v1 same",
		"  length (check): v2 same · v1 same",
	]);
	await shop.judged(
		shop.tryIt(shop.worktree("c", "Monday", "a"), { against: "v1" }),
	);
	expect(show(shop, "v3", { against: "v1" }).text).toContain(
		"v3 against v1\n  says when (judge): same · worse 0 · same 18 · better 0 · 18 replays · score 0, interval −43 to +43\n  kind (judge): worse · worse 18 · same 0 · better 0 · 18 replays · score −100, interval −100 to −57",
	);
	expect(show(shop, "v3", { against: "v8" }).exit).toBe(2);
});

test("a version of an experiment that ended is still shown, by its own questions; one tried in none reads with no replay kept", async () => {
	const shop = await shopWithTwo();
	await shop.finish();
	// as its line is kept once it answered: what ended exp:1, and not the start after it
	shop.records.activity.add({
		kind: "verb",
		act: true,
		command: "gbench finish",
		text: "",
	});
	await shop.start();
	expect(isExperimentAddress(shop.records, "v2")).toBe(true);
	expect(isExperimentAddress(shop.records, "shop/r1")).toBe(false);
	expect(show(shop, "v2").text).toContain("worse         says when");
	expect(show(shop, "exp:1").text).toStartWith("exp:1 ended: ");
	expect(show(shop, "exp:9")).toMatchObject({ exit: 2, text: "no exp:9" });
	// made, and stopped before it was tried (V7-2: a look whose server never answered): read, with no replay kept
	const held = shop.records.versions.get("v1") as VersionRecord;
	shop.records.versions.put({ ...held, name: "v3" });
	expect(isExperimentAddress(shop.records, "v3")).toBe(true);
	const unheld = show(shop, "v3");
	expect(unheld.exit).toBe(0);
	expect(unheld.text).toEndWith("\n  no replay kept");
	expect(unheld.next).toEqual(["gbench try v3 --only r1"]);
});

test("V5-m1: show exp:<n> says its judge files waiting and gbench judge, in the brief's words (one source)", async () => {
	const shop = shopWith();
	await shop.start();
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
		/\n {2}\d+ judge files? waiting(?: \(.*\))?: gbench judge --panel(\n|$)/,
	);
	expect(answer.next[0]).toBe("gbench judge --panel");
	await shop.judged(trying);
	expect(show(shop, "exp:1").text).not.toContain("judge file");
});

test("C3-7: show original reads like a version: its replays kept, its cases, where one is read; never the experiment's status", async () => {
	const shop = await shopWithTwo();
	const answer = show(shop, "original");
	expect(answer.text).toMatch(
		/^exp:1 · original · on 6 cases, 3 replays, against itself\n {2}says when \(judge\): the original against itself −\d+ to \+\d+\n/,
	);
	expect(answer.text).toMatch(
		/\n {2}18 replays kept; one is read with gbench show original\/r\d+\n {2}cases: r1/,
	);
	expect(answer.text).not.toContain("exp:1 running");
	expect(answer.next).toEqual(["gbench show v2"]);
});

test("C3-7: a long output is shown whole in show <version>/<case>; a call alone shows its answer whole", async () => {
	const shop = shopWith();
	await shop.start();
	const long = `it comes Monday ${"and then some more words ".repeat(180)}`;
	// its replays alone: what is shown of an output needs no judge
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt(shop.worktree("long", long));
	const [name = ""] = shop.cases();
	const text = show(shop, `v1/${name}`).text;
	expect(text).not.toContain("characters more");
	expect(text).toContain(long.trim().slice(-60));
	const call = show(shop, `v1/${name}/1/1`).text;
	expect(call).not.toContain("characters more");
	expect(call).toContain(long.trim().slice(-60));
});

test("V6-1: a version not judged yet reads not judged, never a verdict word; while its files wait its next is gbench judge, and a stopped line says why, as show exp:N says (one source)", async () => {
	const shop = shopWith();
	await shop.start();
	// the client's shape: the try line ends with its judge files waiting, nobody judging
	shop.ways.wait = { pollMs: 5, takenMs: 300, answerMs: 60_000 };
	const ended = await shop.tryIt(
		shop.worktree("a", "Monday it comes, thank you"),
	);
	expect(ended.text).toContain("no judging panel asked");
	Halts.note(shop.records, "try", ended);
	const stands = show(shop, "exp:1").text.split("\n");
	const notJudged = stands
		.find((each) => each.startsWith("  v1 · "))
		?.split(" · not judged ")[1]
		?.split(" · partial")[0];
	expect(notJudged).toBeTruthy();
	const cause = stands.find((each) => each.startsWith("  stopped: "));
	expect(cause).toContain("no judging panel asked");
	const waiting = stands.find((each) => each.includes("judge file"));
	expect(waiting).toMatch(
		/judge files? waiting(?: \(.*\))?: gbench judge --panel$/,
	);
	for (const address of ["v1", "exp:1/v1"]) {
		const answer = show(shop, address);
		const lines = answer.text.split("\n");
		// the check's answers are in: it alone has a result
		const waited = lines.filter((each) => !each.includes("length (check): "));
		expect(waited.join("\n")).not.toMatch(
			/can't tell|not judged yet|better|worse/,
		);
		expect(lines).toContain(`  ${"not judged".padEnd(14)}${notJudged}`);
		expect(lines).toContain(cause as string);
		expect(lines).toContain(waiting as string);
		expect(answer.next[0]).toBe("gbench judge --panel");
	}
	await shop.judging();
	expect(show(shop, "v1").text).not.toContain("not judged");
});

test("V6: show <version> --against original carries each question's reason as show <version> says it, never a bare word", async () => {
	const shop = await shopWithTwo();
	const own = show(shop, "v2").text.split("\n");
	const against = show(shop, "v2", { against: "original" }).text.split("\n");
	expect(against[0]).toBe("v2 against original");
	for (const name of ["says when", "kind", "length"]) {
		const line = own.find((each) => each.includes(` ${name} (`)) ?? "";
		const [, label = "", text = ""] =
			/^ {2}(\S.*?)? {2,}[^:]+: (.*)$/.exec(line) ?? [];
		const word =
			label ||
			own
				.slice(0, own.indexOf(line))
				.map((each) => /^ {2}(\S.*?) {2,}/.exec(each)?.[1])
				.findLast(Boolean);
		const by = name === "length" ? "check" : "judge";
		expect(against).toContain(`  ${name} (${by}): ${word} · ${text}`);
	}
});

test("V8-9: after a line ends, show says nothing is under way, never only the stage's count as if it ran", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "it comes Monday")));
	const lines = show(shop).text.split("\n");
	expect(lines).toContain("  now: nothing under way");
	expect(lines.filter((each) => each.startsWith("  now: "))).toHaveLength(1);
});

test("D39: show <version> --judging: from the replays judged to the judgments, a line each, as the page has them; without it, nothing of it", async () => {
	const shop = await shopWithTwo();
	const { records } = shop;
	const [comparison] = records.comparisons
		.of(1)
		.filter(({ setup }) => setup.b === "v2" && setup.a === "original");
	const given = records.comparisons
		.judgements(comparison?.n ?? 0)
		.filter(({ from }) => from.endsWith(".jsonl")).length;
	const plain = show(shop, "v2");
	expect(plain.text).not.toContain("  judging ");
	const { text, data } = show(shop, "v2", { judging: true });
	expect(text).toMatch(/\n {2}judging {7}18 replays judged\n/);
	expect(text).toContain("× 2 criteria a judge answers");
	expect(text).toContain(`= ${given} judgments`);
	const { judging } = data as { judging: { says: string; count: number }[] };
	expect(judging).toEqual((plain.data as { judging: [] }).judging);
	const stage = Overview.of(records)
		.experiments[0]?.versions.find(({ name }) => name === "v2")
		?.stage?.times?.find(({ at }) => at === 3);
	expect(stage).toMatchObject({ done: 18, of: 18 });
	expect(stage?.sum).toEqual(judging);
	expect(show(shop, "original", { judging: true }).text).toMatch(
		/ {2}judging {7}12 replays judged\n/,
	);
});

test("a pair's text printed already is counted, not printed again: readers overlap, and both sides hold the same source", async () => {
	const shop = shopWith();
	await shop.start();
	const source = Array.from(
		{ length: 8 },
		(_, at) => `source line ${at}, the same on every side of the pair`,
	).join("\n");
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt(shop.worktree("a", `it comes Monday\n${source}`));
	const { text } = show(shop, `v1/${shop.cases()[0]}`);
	expect(text.split("source line 3,")).toHaveLength(2);
	expect(text).toMatch(/\n {4}… \d+ lines as above/);
});

test("a judged version says how many pairs wait for the person's label, and where; none once they have all theirs", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes")));
	const { calibrations } = shop.records;
	for (const each of calibrations.of(1)) calibrations.remove(each.n);
	expect(show(shop, "v1").text).not.toContain("to label");
	calibrations.add(1, {
		criteria: ["kind"],
		words: { kind: "kind" },
		pairs: ["r1", "r2"].map((name) => ({
			id: `label-${name}`,
			comparison: 1,
			pair: `p-${name}`,
			case: name,
			samples: { a: "a", b: "b" },
			first: "a" as const,
			half: "random" as const,
			outputs: { kind: ["A", "B"] as [string, string] },
			grader: { kind: { label: "tie" as const } },
			labels: {},
		})),
	});
	expect(show(shop, "v1").text).toMatch(
		/\n {2}2 pairs to label, .*on the page, exp:1\/calibration$/,
	);
	const [draw] = calibrations.of(1);
	for (const name of ["r1", "r2"])
		calibrations.label(draw?.n ?? 0, `label-${name}`, "kind", "A");
	expect(show(shop, "v1").text).not.toContain("to label");
});
