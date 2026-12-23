// A version finished with: confirmed on the conversations held back, or on new replays where none was; each look counted; the
// questions first asked beside those in force; the report, and the same line again.
import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setCap } from "../cost/spending-cap";
import { parseCommand, verbHelpText } from "../lib/verb-table";
import type { Finished } from "./finished";
import { Overview } from "./overview";
import { FILE, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(20_000);

const FIRST = "Monday it comes, thank you";
const finishedIn = ({ data }: { data: unknown }) =>
	data as { finished: Finished; report: string };

test("held back: the version and the original replayed there, confirmed, the report written, the experiment ended", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const before = shop.sent.length;
	const answer = await shop.judged(shop.finish(worktree));
	expect(answer.exit).toBe(0);
	expect(answer.text).toStartWith(
		`v1 · it says: ${FIRST} · confirmed on the 8 conversations held back · better again: says when`,
	);
	expect(answer.text).toContain(
		// m11: those held back counted in conversations, as finish names them
		"held back     says when: better · 8 of 8 conversations up",
	);
	expect(answer.text).toContain("the first look at these conversations");
	// 8 cases, 3 replays, both sides; none of them worked on
	const held = new Set(shop.sent.slice(before).map((id) => id.split("/")[1]));
	expect(shop.sent).toHaveLength(before + 48);
	expect(shop.cases().filter((name) => held.has(name))).toEqual([]);
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	const { report } = finishedIn(answer);
	const page = readFileSync(report, "utf8");
	// C3-8: the header carries its experiment number
	expect(page).toStartWith(
		"# exp:1 · Customers learn when their order arrives\n",
	);
	expect(page).toContain("confirmed on the 8 conversations held back");
	expect(page).toContain("- the person: see, work_on, final");
	// the same line again, and the same with no version: the same answer, nothing sent, nothing drawn
	const drawn = shop.records.comparisons.of(1).length;
	expect((await shop.finish(worktree)).text).toBe(answer.text);
	// m6: with no version, what was learnt: the version confirmed named, never its confirmation again
	const learnt = await shop.finish();
	expect(learnt.text).toStartWith(
		"exp:1 ended: Customers learn when their order arrives\n  v1 confirmed on the 8 conversations held back: gbench show v1",
	);
	expect(learnt.text).toContain(
		"ended with nothing replayed: finishing sent nothing",
	);
	expect(learnt.text).not.toContain("cost nothing");
	expect(learnt.text).not.toContain("better again");
	expect(shop.sent).toHaveLength(before + 48);
	expect(shop.records.comparisons.of(1)).toHaveLength(drawn);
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
	// ended: a new commit there is refused, and is no version yet
	// the looks taken are counted wherever those conversations are held back again
	expect((await shop.start({ "dry-run": true })).text).toContain(
		"8 conversations held back: 3 confirmations, 1 taken by exp:1's finish: 2 left",
	);
	const other = shop.worktree("b", "late");
	expect((await shop.finish(other)).text).toContain("no experiment is running");
	expect(shop.records.versions.list().map(({ name }) => name)).toEqual([
		"original",
		"v1",
	]);
});

test("the held-back pool is the graph's: a later experiment's dry run names the finish that took its one confirmation, and how many more refresh it", async () => {
	const shop = shopWith({ conversations: 12 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	await shop.judged(shop.finish(worktree));
	const later = join(shop.folder, "later.yaml");
	writeFileSync(later, FILE);
	const dry = await shop.start({ "dry-run": true }, later);
	expect(dry.exit).toBe(0);
	expect(dry.text).toContain(
		"6 conversations held back: one confirmation, taken by exp:1's finish: none left",
	);
	// a third of 20 is 7, the fewest a second look reads on
	expect(dry.next).toContain(
		"record 8 more conversations to refresh the held-back set",
	);
});

test("a narrow setup: the dry run says how many more conversations read smaller changes, from the same bound", async () => {
	const shop = shopWith({ conversations: 12 });
	const dry = await shop.start({ "dry-run": true });
	expect(dry.text).toContain(
		"with 6 conversations, only a change of ±43 or more can read better or worse",
	);
	expect(dry.next).toContain(
		"record 6 more conversations to read smaller changes (now only ±43 or more, every conversation up)",
	);
	// 18: a third held back, 12 worked on read ±19
	const wide = shopWith({ conversations: 18 });
	expect(
		(await wide.start({ "dry-run": true })).next.some((each) =>
			each.includes("to read smaller changes"),
		),
	).toBe(false);
});

test("none held back: new replays of the same cases, said to prove less, and kept out of every later verdict", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const before = shop.sent.length;
	const answer = await shop.judged(shop.finish(worktree));
	expect(answer.text).toContain(
		"confirmed on new replays of the same 8 conversations, which proves less",
	);
	expect(shop.sent).toHaveLength(before + 48);
	const { setup } = shop.records.comparisons.of(1).at(-1) ?? {};
	expect(setup?.set).toBe("fresh");
	expect(setup?.pairs.every(({ b }) => shop.sent.indexOf(b) >= before)).toBe(
		true,
	);
	// T105 (V1-57): show says they are new replays, none held back
	const listed = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	});
	expect(listed.text).toContain(
		"  none held back: 24 new replays of 8 conversations, made by finish: ",
	);
	expect(listed.text).not.toContain("  held back:");
	// m7: ended, start never reopens it
	expect((await shop.start()).exit).toBe(2);
});

test("another look asks for more evidence, whatever the version; too few conversations for it: nothing is sent", async () => {
	const shop = shopWith({ conversations: 18 });
	await shop.judged(shop.start());
	const first = await shop.judged(shop.finish(shop.worktree("a", "late")));
	expect(first.exit).toBe(0);
	expect(first.text).toContain(
		"not confirmed on the 6 conversations held back",
	);
	expect(shop.records.experiments.get(1)?.state).toBe("running");
	const worktree = shop.worktree("b", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const sent = shop.sent.length;
	const second = await shop.finish(worktree);
	expect(second.exit).toBe(0);
	expect(second.text.split("\n")[0]).toEndWith(
		"not confirmed: 6 conversations held back can't settle it at another look, it takes 7; nothing was sent",
	);
	expect(shop.sent).toHaveLength(sent);
	expect(finishedIn(second).finished.isConfirmed).toBe(false);
});

test("few conversations, none held back: said first; a second version stops before its first replay, told before it is judged with --full, and finish opens on it", async () => {
	const shop = shopWith({ conversations: 6 });
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	const first = "6 conversations, none held back: enough for one version";
	const { text } = await shop.start({ "dry-run": true });
	expect(text.split("\n")[0]).toBe(
		`${first}; a second needs 7, and confirming on the same ones proves less. From 12, a third is held back, and you can try as many versions as you like: record 6 more first`,
	);
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", "late")));
	expect(said.join("\n")).not.toContain("any more");
	const again = await shop.start({ "dry-run": true });
	expect(again.text.split("\n")[0]).toStartWith(`${first}; 1 was tried.`);
	const worktree = shop.worktree("b", FIRST);
	// a plain round stops before its first replay: better out of reach after 2 versions
	const before = shop.sent.length;
	const stopped = await shop.tryIt(worktree);
	expect(stopped.exit).toBe(0);
	expect(stopped.text).toContain(
		"better out of reach: 6 conversations, a result needs 7",
	);
	expect(shop.sent).toHaveLength(before);
	// --full: replayed and judged all the same, so finish has a version to open on
	const second = await shop.judged(shop.tryIt(worktree, { full: true }));
	expect(second.exit).toBe(0);
	expect(said.join("\n")).toContain(
		"6 conversations can't read it as better any more: after 2 versions that takes 7. A worse can still be told",
	);
	const sent = shop.sent.length;
	const answer = await shop.finish(worktree);
	const why =
		"not confirmed: 6 conversations can't settle it after 2 versions, it takes 7; nothing was sent";
	const [head, next] = answer.text.split("\n");
	expect(head).toEndWith(`· ${why}`);
	expect(next).toContain("from 12, a third is held back to confirm on");
	expect(shop.sent).toHaveLength(sent);
	const page = readFileSync(join(shop.folder, "experiment.report.md"), "utf8");
	expect(page).toContain(`: ${why}.**`);
});

test("1, 2 or 5 conversations: a plain round stops before its first replay; with --full replayed, judged and read, never a result, and finish confirms nothing", async () => {
	for (const conversations of [1, 2, 5]) {
		const shop = shopWith({ conversations });
		const said: string[] = [];
		shop.context.say = (line) => said.push(line);
		expect((await shop.judged(shop.start())).exit).toBe(0);
		const worktree = shop.worktree("a", FIRST);
		const there = `${conversations} conversation${conversations === 1 ? "" : "s"}`;
		// a plain round stops before its first replay; --full replays and judges all the same
		const before = shop.sent.length;
		const stopped = await shop.tryIt(worktree);
		expect(stopped.text).toContain(
			`better out of reach: ${there}, a result needs 6`,
		);
		expect(shop.sent).toHaveLength(before);
		const tried = await shop.judged(shop.tryIt(worktree, { full: true }));
		expect(tried.exit).toBe(0);
		expect(said.join("\n")).toContain(
			`${there} can't read it as better, nor as worse: that takes 6`,
		);
		// won on every one of them, and still no result
		expect(tried.text).toContain(
			`can't tell    says when: ${conversations} of ${conversations} case${conversations === 1 ? "" : "s"} up, 0 down; a result needs 6`,
		);
		const sent = shop.sent.length;
		const finished = await shop.finish(worktree);
		expect(finished.exit).toBe(0);
		expect(finished.text.split("\n")[0]).toEndWith(
			`· not confirmed: ${there} can't settle it, it takes 6; nothing was sent`,
		);
		expect(finishedIn(finished).finished.isConfirmed).toBe(false);
		expect(shop.sent).toHaveLength(sent);
		expect(shop.records.experiments.get(1)?.state).toBe("running");
		const [shown] = Overview.of(shop.records).experiments;
		expect(shown?.best).toBeUndefined();
		expect(shown?.versions.at(-1)?.decided?.kind).toBe("not confirmed");
	}
});

test("nothing asked to win: confirmed where no loss is seen on the conversations held back, not where it can't tell", async () => {
	const finishedWith = async (reply: string) => {
		const shop = shopWith({ conversations: 24 });
		shop.write(FILE.replace(/ {2}better:\n.*\n/, ""));
		await shop.judged(shop.start());
		const worktree = shop.worktree("a", reply);
		return (await shop.judged(shop.finish(worktree))).text.split("\n")[0];
	};
	expect(await finishedWith(FIRST)).toEndWith(
		"· confirmed on the 8 conversations held back · held: kind, length",
	);
	expect(await finishedWith("it comes")).toEndWith(
		"· not confirmed on the 8 conversations held back · got worse: kind",
	);
});

test("too few worked on, enough held back: a version is confirmed on those alone, and never called better again", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const { tuning = [], test: heldBack = [] } =
		shop.records.experiments.get(1)?.setup.cases ?? {};
	const threads = [...heldBack, ...tuning.slice(0, 2)].map((name) =>
		name.replace("r", "thread-"),
	);
	shop.write(
		FILE.replace(
			"{ from: recording:1 }",
			`{ from: [${threads.map((id) => `thread:${id}`).join(", ")}] }`,
		),
	);
	const worktree = shop.worktree("a", FIRST);
	expect((await shop.judged(shop.start())).exit).toBe(0);
	const answer = await shop.judged(shop.finish(worktree));
	expect(answer.text.split("\n")[0]).toEndWith(
		"· confirmed on the 8 conversations held back · better: says when · held: kind, length",
	);
});

test("questions changed on the way: the result under the first ones is told where it is another; what reads worse is named", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	shop.write(FILE.replace("kind: Which", "facts: Which"));
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", "Monday, 10 % off, thank you");
	const answer = await shop.judged(shop.finish(worktree));
	expect(answer.text).toContain(
		"not confirmed on the 8 conversations held back · got worse: facts",
	);
	expect(answer.text).toContain(
		"but           confirmed under the questions first asked · better again: says when",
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
		.filter(({ setup }) => setup.set === "test");
	expect(looks).toHaveLength(1);
});

test("no version: it ends with what was learnt, each version's result, what none won", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	// --full: read worse whole, not stopped once better is out of reach
	await shop.judged(shop.tryIt(shop.worktree("a", "late"), { full: true }));
	const answer = await shop.finish();
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain("exp:1 ended: Customers learn when");
	expect(answer.text).toContain("no version was confirmed");
	expect(answer.text).toContain("v1 · it says: late · worse");
	expect(answer.text).toContain("never won     says when");
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	expect(readFileSync(finishedIn(answer).report, "utf8")).toContain(
		"no version was confirmed",
	);
});

test("over the budget it is refused, with the line that raises it; the same line then goes on", async () => {
	const shop = shopWith({ conversations: 24, dollars: 1 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const stopped = await shop.finish(worktree);
	expect(stopped.exit).toBe(2);
	expect(stopped.next[0]).toStartWith("gbench budget ");
	setCap(shop.records, 5, "go on", "2026-12-19T12:00:00Z");
	expect((await shop.judged(shop.finish(worktree))).exit).toBe(0);
});

test("not confirmed on the conversations held back: what is next is another version, never one of them opened", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const answer = await shop.judged(shop.finish(shop.worktree("a", "it comes")));
	const { finished } = finishedIn(answer);
	expect(finished.isConfirmed).toBe(false);
	expect(finished.held?.lost.length).toBeGreaterThan(0);
	expect(answer.next).toEqual(["gbench try ../a"]);
});

test("T15: finish with no version ends the experiment free, and says so; its help says so too", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const before = shop.sent.length;
	const ended = await shop.finish();
	expect(ended.exit).toBe(0);
	expect(ended.text).toContain(
		"ended with nothing replayed: finishing sent nothing",
	);
	// final-walk: one figure for what it cost, the experiment's, never "cost nothing" beside it
	expect(ended.text).toMatch(/\n {2}cost +\$/);
	expect(ended.text).not.toContain("cost nothing");
	expect(shop.sent).toHaveLength(before);
	const command = parseCommand(["finish"]);
	if ("refused" in command) throw new Error(command.refused);
	expect(verbHelpText(command.entry)).toContain(
		"with no version   the experiment ends with what was learnt: nothing is replayed, it costs nothing",
	);
});

test("T48: finish goes on past a call the API refused; its held-back replays are shown by case, the refused call said not billed", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", `${FIRST} by claude-haiku-5-5-refused`);
	await shop.judged(shop.tryIt(worktree));
	const before = shop.sent.length;
	const answer = await shop.judged(shop.finish(worktree));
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
	expect(shown.text).toContain(
		"never answered (refused by the API, or the run cut): not billed, $0",
	);
	// T54: said where it was made
	expect(shown.text).toContain(
		`v1/${name} · turn 1 · "question of ${name}" · replay 1 of 3 · replayed in finish `,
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
			"  held back: 24 replays of 8 conversations, made by finish: ",
		);
		expect(listed.text).toContain(`gbench show ${version}/`);
	}
});

test("T72: a check asked otherwise since has one right row, under the name in force; how sure in words; the versions' worktrees said at the first start", async () => {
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
	const first = await shop.judged(shop.start());
	expect(first.text).toContain(
		"versions live as git worktrees of your repo under ",
	);
	shop.write(withCheck("b"));
	const again = await shop.judged(shop.start());
	expect(again.text).not.toContain("versions live as git worktrees");
	const answer = await shop.judged(shop.finish(shop.worktree("a", FIRST)));
	const rights = answer.text
		.split("\n")
		.filter((each) => /names/.test(each) && /of 24/.test(each));
	expect(rights).toEqual(["  right         names: 24 of 24 · original 24"]);
	expect(answer.text).not.toContain("(first)");
	expect(answer.text).toContain(
		"how sure      the first look at these conversations: a result counts only when it is 95 % sure",
	);
});

test("T123 (c1v1-4): those held back are one count, in conversations, in the dry run, show and finish, where a conversation holds two cases", async () => {
	// 36 cases, two to a conversation: 18 conversations, a third of them held back
	const shop = shopWith({
		conversations: 36,
		threadOf: (n) => `thread-${Math.floor(n / 2)}`,
	});
	const show = (args: string[] = []) =>
		showExperiment(shop.context, {
			verb: "show",
			args,
			flags: {},
			folder: shop.folder,
		}).text;
	expect((await shop.start({ "dry-run": true })).text).toContain(
		"6 conversations held back",
	);
	await shop.judged(shop.start());
	expect(show()).toMatch(/, \d+ conversations, 6 held back\n/);
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const finished = await shop.judged(shop.finish(worktree));
	expect(finished.text).toContain("the 6 conversations held back");
	expect(show(["v1"])).toMatch(
		/\n {2}held back: \d+ replays of 6 conversations, made by finish: /,
	);
});

test("m7: after finish, start on its file never reopens the ended experiment: it says it ended and points at show", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	await shop.judged(shop.finish(worktree));
	const sent = shop.sent.length;
	const again = await shop.start();
	expect(again.exit).toBe(2);
	expect(again.text).toStartWith("exp:1 ended: finished · v1 confirmed");
	expect(again.next[0]).toBe("gbench show");
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	expect(shop.sent).toHaveLength(sent);
});

test("SH3-11: a bare finish that confirmed nothing ends it too: start on its file never reopens it, nothing sent", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	await shop.judged(shop.finish());
	expect(shop.records.decisions.of(1)).toEqual([]);
	const sent = shop.sent.length;
	const again = await shop.start();
	expect(again.exit).toBe(2);
	expect(again.text).toStartWith(
		"exp:1 ended: finished; its file starts it no more",
	);
	expect(again.next[0]).toBe("gbench show");
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	expect(shop.sent).toHaveLength(sent);
});
