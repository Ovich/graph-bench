// A version finished with: confirmed on recorded cases no version has run on; the
// questions first asked beside those in force; the report, and the same line again.
import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setDailyBudget } from "../cost/daily-budget";
import { parseCommand, verbHelpText } from "../lib/verb-table";
import type { Finished } from "./finished";
import { Overview } from "./reading/overview";
import { FILE, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(20_000);

const FIRST = "Monday it comes, thank you";
const finishedIn = ({ data }: { data: unknown }) =>
	data as { finished: Finished; report: string };

test("confirmed on cases no version ran on: the version and the original replayed there, the report written, the experiment goes on until finish", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const before = shop.sent.length;
	const answer = await shop.judged(shop.confirm(worktree, "8"));
	expect(answer.exit).toBe(0);
	expect(answer.text).toStartWith(
		`v1 · it says: ${FIRST} · confirmed on 8 cases no version had run on · better again: says when`,
	);
	expect(answer.text).toContain(
		// m11: counted in conversations, as finish names them
		"new cases     says when (judge): better · worse 0 · same 0 · better 24 · 24 replays",
	);
	expect(answer.text).toContain("these cases looked at once");
	// 8 cases, 3 replays, both sides; none of them worked on
	const held = new Set(shop.sent.slice(before).map((id) => id.split("/")[1]));
	expect(shop.sent).toHaveLength(before + 48);
	expect(shop.cases().filter((name) => held.has(name))).toEqual([]);
	// runs-cases-waves#D12: confirming ends nothing
	expect(shop.records.experiments.get(1)?.state).toBe("running");
	const { report } = finishedIn(answer);
	const page = readFileSync(report, "utf8");
	// C3-8: the header carries its experiment number
	expect(page).toStartWith(
		"# exp:1 · Customers learn when their order arrives\n",
	);
	expect(page).toContain("confirmed on 8 cases no version had run on");
	expect(page).toContain("- the person: see, work_on, final");
	// the same line again, and the same with no version: the same answer, nothing sent
	expect((await shop.confirm(worktree)).text).toBe(answer.text);
	// V1-59: show says what finish found, its result there, and goes on to the end of it
	const confirmedShown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	});
	expect(confirmedShown.text).toContain(
		"\n  confirmed on 8 cases no version had run on · better again: says when · held: kind, length\n",
	);
	expect(confirmedShown.text).toContain(
		"new cases     says when (judge): better · worse 0 · same 0 · better 24 · 24 replays",
	);
	expect(confirmedShown.next).toEqual(["gbench finish"]);
	// m6: with no version, what was learnt: the version confirmed named, never its confirmation again
	const learnt = await shop.finish();
	expect(learnt.text).toStartWith(
		"exp:1 ended: Customers learn when their order arrives\n  v1 confirmed on 8 cases no version had run on: gbench show v1",
	);
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	// V1-58: said of finishing alone, never as if the experiment had replayed nothing
	expect(learnt.text).toEndWith("\n  finishing sent nothing");
	expect(learnt.text).not.toContain("nothing replayed");
	expect(learnt.text).not.toContain("cost nothing");
	expect(learnt.text).not.toContain("better again");
	expect(shop.sent).toHaveLength(before + 48);
	// the original against itself too, there as on the cases worked on: its band (V1-22)
	expect(shop.records.comparisons.of(1)).toHaveLength(4);
	// T122: ended, show v1 reads finish's comparison, and its next runs: the experiment, never a refused try
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	});
	const last = shop.records.comparisons.of(1).at(-1);
	expect(
		(shown.data as { verdict: { comparison: number } }).verdict.comparison,
	).toBe(last?.n as number);
	expect(shown.text).toContain(
		"\n  confirmed on 8 cases no version had run on · ",
	);
	// m10: never a circle: the experiment points at the version, the version on into one of its cases
	const stands = showExperiment(shop.context, {
		verb: "show",
		args: ["exp:1"],
		flags: {},
		folder: shop.folder,
	});
	expect(stands.next).toContain("gbench show v1");
	expect(shown.next).toHaveLength(1);
	expect(shown.next[0]).toMatch(/^gbench show v1\/r\d+$/);
	// ended is no end: a new commit is the next version of it
	const other = shop.worktree("b", "late");
	expect((await shop.judged(shop.tryIt(other))).text).toStartWith(
		"exp:1 · v2 · ",
	);
	expect(shop.records.experiments.running()?.n).toBe(1);
});

test("nothing asked under better: confirmed where every one is better or the same on the new cases, not where one is worse", async () => {
	const finishedWith = async (reply: string) => {
		const shop = shopWith({ conversations: 24 });
		shop.write(FILE.replace(/ {2}better:\n.*\n/, ""));
		await shop.start();
		const worktree = shop.worktree("a", reply);
		await shop.judged(shop.tryIt(worktree));
		return (await shop.judged(shop.confirm(worktree, "8"))).text.split("\n")[0];
	};
	expect(await finishedWith(FIRST)).toEndWith(
		"· confirmed on 8 cases no version had run on · held: kind, length",
	);
	expect(await finishedWith("it comes")).toEndWith(
		"· not confirmed on 8 cases no version had run on · worse: kind",
	);
});

test("two worked on, more unused: a version is confirmed on those alone, and never called better again", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree, { cases: "2" }));
	const answer = await shop.judged(shop.confirm(worktree, "8"));
	expect(answer.text.split("\n")[0]).toEndWith(
		"· confirmed on 8 cases no version had run on · better: says when · held: kind, length",
	);
});

test("a version is confirmed on however few cases, and nothing holds it back or tells it to take more", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const told: string[] = [];
	shop.context.say = (line) => told.push(line);
	const two = await shop.judged(shop.confirm(worktree, "2"));
	expect(two.text.split("\n")[0]).toEndWith(
		"· can't tell on 2 cases no version had run on · says when: worse 0 · same 0 · better 6 · 6 replays · score +100, interval −100 to +100",
	);
	expect(two.text).toContain("interval −100 to +100");
	const v1 = Overview.experimentsOf(shop.records)[0]?.versions.at(-1);
	expect(v1?.decided?.kind).toBe("can't tell");
	expect(v1?.stage).toMatchObject({
		words: "confirmation · can't tell",
		cameTo: "can't tell",
	});
	const five = await shop.judged(shop.confirm(worktree, "5"));
	expect(five.text.split("\n")[0]).toContain(
		"· confirmed on 5 cases no version had run on · better again: says when",
	);
	expect([...told, two.text, five.text].join("\n")).not.toMatch(
		/too few|first look|a result takes|can only answer/,
	);
});

test("SH-8: a confirmed version's show calls each part as finish does: the final step and the new cases it was confirmed on, then worked on", async () => {
	const shop = shopWith({ conversations: 24 });
	shop.write(
		`${FILE}  at the final step: { better: { facts: Which promises only what the shop can keep? } }\n`,
	);
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const finished = (await shop.judged(shop.confirm(worktree, "8"))).text;
	const { text } = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	});
	const partsOf = (answer: string) => {
		const lines = answer.split("\n");
		const from = lines.findIndex((each) => each.startsWith("  final step"));
		const worked = lines.findIndex((each) => each.startsWith("  worked on"));
		return lines.slice(from, worked + 4);
	};
	expect(text.match(/^ {2}final step/gm)).toHaveLength(1);
	expect(partsOf(text)).toEqual(partsOf(finished));
	expect(partsOf(text)).toHaveLength(8);
});

test("questions changed on the way: the result under the first ones is told where it is another; what reads worse is named", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const worktree = shop.worktree("a", "Monday, 10 % off, thank you");
	await shop.judged(shop.tryIt(worktree));
	// after a version was tried: before one, a rubric is reworked in place
	shop.write(FILE.replace("says when: Which", "facts: Which"));
	await shop.start();
	await shop.judged(shop.tryIt(worktree));
	const answer = await shop.judged(shop.confirm(worktree, "8"));
	expect(answer.text).toContain(
		"not confirmed on 8 cases no version had run on · worse: facts",
	);
	expect(answer.text).toContain(
		"but           confirmed under the first rubric · better again: says when",
	);
	// V6-4: versions named, never an internal comparison id, in the answer and the person's report alike
	expect(answer.text).toContain(
		"reads worse   v1 against original on the cases worked on: facts\n",
	);
	expect(answer.text).not.toContain("compare:");
	expect(readFileSync(finishedIn(answer).report, "utf8")).not.toMatch(
		/\(compare:\d+\)/,
	);
	// both were asked in one look
	const looks = shop.records.comparisons
		.of(1)
		.filter(({ setup }) => setup.isConfirming && !setup.selfCheck);
	expect(looks).toHaveLength(1);
});

test("one that must not get worse and did: the version is confirmed all the same, the worse named beside it, in finish, show, the list and the report", async () => {
	const shop = shopWith({ conversations: 24 });
	shop.write(FILE.replace("kind: Which", "facts: Which"));
	await shop.start();
	const worktree = shop.worktree("a", "Monday, 10 % off, thank you");
	await shop.judged(shop.tryIt(worktree));
	const answer = await shop.judged(shop.confirm(worktree, "8"));
	const said =
		"confirmed on 8 cases no version had run on · better again: says when · worse: facts";
	expect(answer.text).toContain(`· ${said}`);
	expect(answer.next).toEqual(["gbench show v1"]);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.text).toContain(`\n  ${said}`);
	expect(shown.next).toEqual(["gbench finish"]);
	expect(readFileSync(finishedIn(answer).report, "utf8")).toContain(said);
	expect(shop.records.decisions.of(1).at(-1)?.kind).toBe("confirmed");
});

test("no version: it ends with what was learnt, each version's result, what none won", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "late")));
	const answer = await shop.finish();
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain("exp:1 ended: Customers learn when");
	expect(answer.text).toContain("no version was confirmed");
	expect(answer.text).toContain("v1 · it says: late · worse");
	expect(answer.text).toContain("never better  says when");
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	expect(readFileSync(finishedIn(answer).report, "utf8")).toContain(
		"no version was confirmed",
	);
});

test("over the budget it is refused, with the line that raises it; the same line then goes on", async () => {
	const shop = shopWith({ conversations: 24, dollars: 0.5 });
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const stopped = await shop.confirm(worktree, "8");
	expect(stopped.exit).toBe(2);
	expect(stopped.next[0]).toStartWith("gbench budget ");
	setDailyBudget(shop.records, 5, "go on", "2026-12-19T12:00:00Z");
	expect((await shop.judged(shop.confirm(worktree, "8"))).exit).toBe(0);
});

test("not confirmed: what is next is a case it lost", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const worktree = shop.worktree("a", "it comes");
	await shop.judged(shop.tryIt(worktree));
	const answer = await shop.judged(shop.confirm(worktree, "8"));
	const { finished } = finishedIn(answer);
	expect(finished.kind).toBe("not confirmed");
	expect(finished.held?.lost.length).toBeGreaterThan(0);
	expect(answer.next).toEqual([
		`gbench show v1/${finished.held?.lost[0]?.case}`,
	]);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.text).toContain(
		"\n  not confirmed on 8 cases no version had run on · ",
	);
	expect(shown.next).not.toContain("gbench finish");
});

test("T15: finish with no version ends the experiment free, and says so; its help says so too", async () => {
	const shop = shopWith();
	await shop.start();
	const before = shop.sent.length;
	const ended = await shop.finish();
	expect(ended.exit).toBe(0);
	expect(ended.text).toEndWith("\n  finishing sent nothing");
	// final-walk: one figure for what it cost, the experiment's, never "cost nothing" beside it
	expect(ended.text).toMatch(/\n {2}cost +\$/);
	expect(ended.text).not.toContain("cost nothing");
	expect(shop.sent).toHaveLength(before);
	const command = parseCommand(["finish"]);
	if ("refused" in command) throw new Error(command.refused);
	expect(verbHelpText(command.entry)).toContain(
		"the experiment ends, with what was learnt: its report written beside its file, nothing sent, it costs nothing",
	);
});

test("T48: finish goes on past a call the API refused; the replays it made are shown by case, the refused call said not billed", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const worktree = shop.worktree("a", `${FIRST} by claude-haiku-5-5-refused`);
	await shop.judged(shop.tryIt(worktree));
	const before = shop.sent.length;
	const answer = await shop.judged(shop.confirm(worktree, "8"));
	expect(answer.exit).toBe(0);
	expect(answer.text).not.toContain("with no price");
	expect(shop.sent).toHaveLength(before + 48);
	const held = shop.sent.slice(before).find((id) => id.includes("/v1/"));
	const [, name] = held?.split("/") ?? [];
	expect(shop.cases()).not.toContain(name);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: [`v1/${name}`],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.exit).toBe(0);
	expect(shown.text).toMatch(/calls? of v1, \d never answered, /);
	const refused = shop.records.samples
		.get(held ?? "")
		?.calls.findIndex(({ usage }) => usage === null);
	const call = showExperiment(shop.context, {
		verb: "show",
		args: [`v1/${name}/1/${(refused ?? 0) + 1}`],
		flags: {},
		folder: shop.folder,
	});
	expect(call.text).toContain(
		"never answered (refused by the API, or the run cut): not billed, $0",
	);
	// T54: said where it was made
	expect(shown.text).toContain(
		`v1/${name} · replay 1 of 3 · replayed in finish `,
	);
	// `show <version>` and the original's standing list them by case
	for (const version of ["v1", "original"]) {
		const listed = showExperiment(shop.context, {
			verb: "show",
			args: [version],
			flags: {},
			folder: shop.folder,
		});
		expect(listed.text).toContain(
			"  to confirm: 24 replays of 8 cases, made by finish: ",
		);
		expect(listed.text).toContain(`gbench show ${version}/`);
	}
});

test("T72: a check asked otherwise since has one right row, under the name in force; how sure in words", async () => {
	const shop = shopWith({ conversations: 24 });
	mkdirSync(join(shop.folder, "checks"), { recursive: true });
	writeFileSync(
		join(shop.folder, "checks", "names.mjs"),
		`export const nodes = ["write"];\nexport default ({ nodes }) => ({ right: JSON.stringify(nodes[0].output).includes("Monday") ? 1 : 0, of: 1 });`,
	);
	const withCheck = (arg: string) =>
		FILE.replace(
			"    length:",
			`    names: { check: ./checks/names.mjs ${arg} }\n    length:`,
		);
	shop.write(withCheck("a"));
	await shop.start();
	shop.write(withCheck("b"));
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const answer = await shop.judged(shop.confirm(worktree, "8"));
	const rights = answer.text
		.split("\n")
		.filter((each) => /names/.test(each) && /of 24/.test(each));
	expect(rights).toEqual(["  right         names: 24 of 24 · original 24"]);
	expect(answer.text).not.toContain("(first)");
	expect(answer.text).toContain(
		"how sure      these cases looked at once: a result counts only when it is 95 % sure",
	);
});

test("ended, then started again: another experiment, on the replays there are, nothing sent twice", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	await shop.finish();
	const sent = shop.sent.length;
	expect((await shop.start()).text).toStartWith("exp:2 opened");
	await shop.judged(shop.tryIt(worktree));
	expect(shop.sent).toHaveLength(sent);
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
});

test("finish takes a version only with --confirm: refused, show says where it stands", async () => {
	const { finishVerbOf } = await import("./finish-verb");
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	const refused = await finishVerbOf(shop.ways)(shop.context, {
		verb: "finish",
		args: ["v1"],
		typed: "v1",
		flags: {},
		folder: shop.folder,
	});
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("only with --confirm; gbench show <version>");
	expect(shop.records.experiments.running()?.n).toBe(1);
});

test("the original run first on every case: those no version ran on are left to confirm one, its replays there used, the report and show naming both references", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	await shop.judged(shop.tryIt("original", { cases: "24", replays: "1" }));
	expect(shop.sent).toHaveLength(24);
	const all = shop.cases();
	const picked = all.slice(-2);
	await shop.judged(
		shop.tryIt(shop.worktree("a", "late"), { cases: picked.join(",") }),
	);
	await shop.judged(shop.tryIt(shop.worktree("b", "Monday"), { cases: "8" }));
	const third = shop.worktree("c", FIRST);
	await shop.judged(shop.tryIt(third, { cases: "8", against: "v2" }));
	const ofVersions = new Set(
		shop.sent
			.map((id) => id.split("/"))
			.flatMap(([, name = "", version]) =>
				version === "original" ? [] : [name],
			),
	);
	expect(ofVersions.size).toBe(10);

	const unsaid = await shop.confirm(third);
	expect(unsaid.text).toContain("on how many cases? 14 cases of ");
	const before = shop.sent.length;
	const answer = await shop.judged(shop.confirm(third, "14"));
	expect(answer.exit).toBe(0);
	expect(answer.text.split("\n")[0]).toContain(
		"on 14 cases no version had run on",
	);
	const sent = shop.sent.slice(before);
	const on = (version: string) =>
		sent.filter((id) => id.split("/")[2] === version);
	expect(sent.some((id) => ofVersions.has(id.split("/")[1] ?? ""))).toBe(false);
	// the original's one replay of each is there: two more bring it to three
	expect([on("original").length, on("v3").length]).toEqual([28, 42]);
	expect(new Set(shop.sent).size).toBe(shop.sent.length);

	const page = readFileSync(finishedIn(answer).report, "utf8");
	expect(page).toContain(
		"| on the cases worked on, against v2 | on 14 cases no version had run on, against original |",
	);
	const references =
		"\n  against       original on the new cases, v2 on those worked on\n";
	expect(answer.text).toContain(references);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v3"],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.text).toContain(references);
	expect((await shop.confirm(third, "24")).text).toContain("14 cases");
	// the next version's line asks no judge of the original against itself on what confirmed this one
	await shop.judged(shop.tryIt(shop.worktree("d", "soon"), { cases: "8" }));
	const confirming = new Set(sent.map((id) => id.split("/")[1]));
	const workedOn = shop.records.comparisons
		.of(1)
		.filter(({ setup }) => setup.selfCheck && !setup.isConfirming)
		.flatMap(({ setup }) => setup.pairs.map((pair) => pair.case));
	expect(workedOn.filter((name) => confirming.has(name))).toEqual([]);
});

test("confirmed on cases named by hand, some of one thread: how many they count as, in the answer, in show and in the report", async () => {
	const shop = shopWith({
		conversations: 6,
		threadOf: (n) => (n >= 4 ? "one" : `alone-${n}`),
	});
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you"), {
			cases: "r1,r2",
		}),
	);
	const answer = await shop.judged(shop.confirm("v1", "r3,r4,r5"));
	const words = "on 3 cases no version had run on, counted as 2";
	expect(answer.text).toContain(words);
	expect(readFileSync(finishedIn(answer).report, "utf8")).toContain(words);
	const show = (address: string) =>
		showExperiment(shop.context, {
			verb: "show",
			args: [address],
			flags: {},
			folder: shop.folder,
		}).text;
	expect(show("v1")).toContain(words);
	expect(show("v1")).toContain("9 replays of 3 cases, counted as 2, made by");
});
