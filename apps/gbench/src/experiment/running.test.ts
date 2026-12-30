// An experiment the whole way, on a made-up shop with stand-in judges: started from its file, a version tried, its verdict,
// what the same line does again, what stops it and what an edit of the file does.
import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { git } from "../lib/git-fixture";
import type { ComparisonRecord, ExperimentRecord } from "../records";
import { stateOf } from "./experiment-state";
import { FILE, MODEL, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import type { VersionVerdict } from "./verdict";
import { Work } from "./work";
import { waitMsOf } from "./working";

// git runs several times a version
setDefaultTimeout(20_000);

const FIRST = "Monday it comes, thank you";
const saysOf = (answer: { data: unknown }) =>
	Object.fromEntries(
		(answer.data as { verdict: VersionVerdict }).verdict.questions.map(
			({ name, says }) => [name, says],
		),
	);

test("from the file to a verdict: replays and judges, what is better and what cannot be told, and a line that can be run", async () => {
	const shop = shopWith();
	const started = await shop.start();
	expect(started.exit).toBe(0);
	expect(started.text).toStartWith("exp:1 opened · measured from ");
	expect(started.next).toEqual(["gbench try original --cases 3 --replays 2"]);
	const answer = await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	expect(answer.exit).toBe(0);
	expect(saysOf(answer)).toEqual({
		"says when": "better",
		kind: "same",
		length: "same",
	});
	expect(answer.text).toContain(`v1 · it says: ${FIRST}`);
	// V6-2: a better result carries its score and interval, in the one score unit compare and the page say them in
	expect(answer.text).toMatch(
		/better {8}says when \(judge\): worse 0 · same 0 · better 18 · 18 replays · score \+\d+, interval [+−]\d+ to \+\d+/,
	);
	expect(answer.text).toContain(
		"same          kind (judge): worse 0 · same 18 · better 0 · 18 replays · score 0, interval −43 to +43",
	);
	expect(answer.text).toContain("cost          $0.18 · left today $49.63");
	expect(answer.text).toContain(
		"the next version: change ../a, commit, then gbench try ../a",
	);
	expect(answer.next).toEqual(["gbench try v1 --cases all", "gbench try ../a"]);
	expect(shop.sent).toHaveLength(36);
});

test("T47: typed in a subfolder, the next version's lines name the work folder from there", async () => {
	const shop = shopWith();
	shop.context.callerFolder = join(shop.folder, "packages", "graph-server");
	await shop.start();
	await shop.judged(shop.tryIt("original", { cases: "all" }));
	// the original's outputs read, the first version is next, with how one is made
	const read = showExperiment(shop.context, {
		verb: "show",
		args: ["original/r1"],
		flags: {},
		folder: shop.folder,
	});
	expect(read.next[0]).toMatch(
		/^git worktree add \.\.\/\.\.\/\.\.\/shop-shop-work -b shop-shop-work [0-9a-f]{7}$/,
	);
	expect(read.text).toContain(
		"then gbench try ../../../shop-shop-work (try takes that folder, the worktree's root);",
	);
});

test("the same line again sends nothing and asks no judge; the same verdict", async () => {
	const shop = shopWith();
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	const first = await shop.judged(shop.tryIt(worktree));
	const again = await shop.tryIt(worktree);
	// how the judges agree with themselves is said once, where they were just asked
	expect(again.text).toBe(
		first.text.replace(/\n {2}the judges agree with themselves: .*/, ""),
	);
	expect((await shop.start()).exit).toBe(0);
	expect(shop.sent).toHaveLength(36);
});

test("cut off in the middle of its replays, the same line sends only what is missing", async () => {
	const shop = shopWith();
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	let left = 7;
	shop.ways.onReplay = () => {
		if (!left--) throw new Error("the bench ended");
	};
	await expect(shop.tryIt(worktree)).rejects.toThrow("the bench ended");
	const before = shop.sent.length;
	expect(before).toBeGreaterThanOrEqual(7);
	expect(before).toBeLessThan(18);
	shop.ways.onReplay = () => {};
	const answer = await shop.judged(shop.tryIt(worktree));
	expect(answer.exit).toBe(0);
	expect(shop.sent).toHaveLength(36);
	expect(new Set(shop.sent).size).toBe(36);
});

test("T47: a try whose replays outlast the bound answers how far they are, exit 3, the same line; that line joins them", async () => {
	const shop = shopWith();
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	const send = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = (send as NonNullable<typeof send>)(records, reach);
		return {
			...sender,
			replay: async (...args) => {
				await Bun.sleep(20);
				return sender.replay(...args);
			},
		};
	};
	shop.context.boundMs = 50;
	const bounded = await shop.tryIt(worktree);
	expect(bounded.exit).toBe(EXIT.stillRunning);
	expect(bounded.text).toMatch(
		/^still under way: replaying v1 · \d+ of 18 replays, (estimating…|about \d+ min left|under a minute left); the same line joins it$/,
	);
	expect(bounded.next).toEqual([gbenchLine("try", worktree, "--cases", "6")]);
	delete shop.context.boundMs;
	const joined = await shop.judged(shop.tryIt(worktree, { cases: "6" }));
	expect(joined.exit).toBe(0);
	expect(new Set(shop.sent).size).toBe(36);
	expect(shop.sent).toHaveLength(36);
});

test("T116b: a held line says where its work is each minute, exit 3 only past its --wait, the same line with it as next", async () => {
	const shop = shopWith();
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	const send = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = (send as NonNullable<typeof send>)(records, reach);
		return {
			...sender,
			replay: async (...args) => {
				await Bun.sleep(200);
				return sender.replay(...args);
			},
		};
	};
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	// a minute is 50 ms here, the bound 12 of them; each replay takes 200
	shop.context.progressEveryMs = 50;
	shop.context.boundMs = 600;
	const bounded = await shop.tryIt(worktree, { wait: "3" });
	expect(bounded.exit).toBe(EXIT.stillRunning);
	expect(bounded.next).toEqual([
		`${gbenchLine("try", worktree, "--cases", "6")} --wait 3`,
	]);
	// beside try's own lines, where it is, each "minute"
	const progress = said.filter((line) => line.startsWith("still under way,"));
	expect(progress.length).toBeGreaterThanOrEqual(2);
	for (const line of progress)
		expect(line).toMatch(
			/^still under way, \d+ min: replaying v1 · \d+ of 18 replays/,
		);
	delete shop.context.boundMs;
	delete shop.context.progressEveryMs;
	delete shop.context.say;
});

test("T116b: --wait is 8 minutes unsaid, 90 s with 0, whole minutes else; anything else refused before any work", async () => {
	expect(waitMsOf(undefined)).toBe(8 * 60_000);
	expect(waitMsOf("0")).toBe(90_000);
	expect(waitMsOf("3")).toBe(3 * 60_000);
	expect(waitMsOf("2.5")).toEqual({
		refused: '--wait takes whole minutes, 0 or more: "2.5" is not',
	});
	const shop = shopWith();
	const refused = await shop.start({ wait: "soon" });
	expect(refused.exit).toBe(EXIT.refused);
	expect(shop.sent).toHaveLength(0);
});

test("T47: what a line did not send, already in from an earlier one, is named", async () => {
	const shop = shopWith();
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	let left = 7;
	shop.ways.onReplay = () => {
		if (!left--) throw new Error("the bench ended");
	};
	await expect(shop.tryIt(worktree)).rejects.toThrow("the bench ended");
	const before = shop.records.experiments.held(1).length;
	shop.ways.onReplay = () => {};
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	await shop.judged(shop.tryIt(worktree));
	expect(said.join("\n")).toContain(
		` for ${36 - before} of 36 replays: ${before} in from an earlier line`,
	);
});

test("what breaks one replay stops the others before the line ends: nothing goes on being sent behind it", async () => {
	const shop = shopWith();
	await shop.start();
	shop.ways.onReplay = () => {
		throw new Error("the records are locked");
	};
	await expect(shop.tryIt(shop.worktree("a", FIRST))).rejects.toThrow(
		"the records are locked",
	);
	const sent = shop.sent.length;
	await Bun.sleep(30);
	expect(shop.sent).toHaveLength(sent);
	expect(Work.isUnderway(shop.records)).toBe(false);
});

test("the same line twice is one, and two judging panels share its files", async () => {
	const shop = shopWith();
	await shop.start();
	const a = shop.worktree("a", FIRST);
	const [one, same, files, others] = await Promise.all([
		shop.tryIt(a),
		shop.tryIt(a),
		shop.judging(),
		shop.judging(),
	]);
	expect(same).toBe(one);
	expect(one.text).toStartWith("exp:1 · v1 · ");
	const other = await shop.judged(shop.tryIt(shop.worktree("b", "late")));
	expect(other.text).toStartWith("exp:1 · v2 · ");
	expect(saysOf(other)).toMatchObject({ "says when": "worse", kind: "worse" });
	// how often chance alone would read better is said of a better alone
	expect(one.text).toContain("that is no better would read like this");
	expect(other.text).not.toContain("would read like this");
	expect(shop.sent).toHaveLength(54);
	expect(new Set([...files, ...others]).size).toBe(
		files.length + others.length,
	);
});

test("--against another version: judged against that one, what it loses there named", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	const answer = await shop.judged(
		shop.tryIt(shop.worktree("b", "Monday it comes", "a"), { against: "v1" }),
	);
	expect(answer.text).toContain(" · on 6 cases, 3 replays, against v1");
	expect(answer.text).toMatch(/same +says when \(judge\): /);
	expect(answer.text).toMatch(/worse +kind \(judge\): /);
	expect(answer.text).toMatch(
		/look at +r\d+ is worse on kind in 3 of 3: A = v\d, B = v\d: "by rule"/,
	);
	expect(answer.next[0]).toBe("gbench show v2/r1");
	// not said again, it is the original once more
	const original = await shop.judged(shop.tryIt("v2"));
	expect(original.text).toContain(
		" · on 6 cases, 3 replays, against the original",
	);
});

test("--only looks at one case, once, with no judge and no verdict; --replays more", async () => {
	const shop = shopWith();
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	const only = "r1";
	const look = await shop.tryIt(worktree, { only });
	expect(look.text).toContain("$0.020 for 2 replays");
	expect(look.text).toContain(FIRST);
	expect(shop.records.experiments.get(1)?.setup.versions).toEqual(["original"]);
	await shop.judged(shop.tryIt(worktree));
	expect(shop.sent).toHaveLength(18 + 18);
	// a version there is, by its name; a folder of that name that is no checkout changes nothing
	mkdirSync(join(shop.folder, "v1"));
	const more = await shop.judged(shop.tryIt("v1", { replays: "5" }));
	expect(more.exit).toBe(0);
	// five a case in all, of both
	expect(shop.sent).toHaveLength(2 * 30);
	const wrong: Record<string, string>[] = [{ only: "r99" }, { replays: "900" }];
	for (const flags of wrong)
		expect((await shop.tryIt(worktree, flags)).exit).toBe(2);
	// more than the budget holds: refused, and the next line asks for as many as before
	const again = await shop.tryIt("v1", { replays: "900" });
	expect(again.text).toContain("over");
	expect(again.next[0]).toStartWith("gbench budget ");
	expect((await shop.tryIt("v1")).exit).toBe(0);
});

test("files not committed: the commit is what runs, and the first line names it and them", async () => {
	const shop = shopWith();
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	await shop.start();
	said.length = 0;
	const worktree = shop.worktree("a", FIRST);
	writeFileSync(join(worktree, "reply.txt"), "changed since");
	writeFileSync(join(worktree, "new.txt"), "x");
	const answer = await shop.judged(shop.tryIt(worktree));
	const { commit = "" } = shop.records.versions.get("v1") ?? {};
	const first = `v1 is ${commit.slice(0, 7)} "it says: ${FIRST}"; not in it, 2 files not committed: reply.txt, new.txt`;
	expect(said[0]).toBe(first);
	expect(answer.text.split("\n")[0]).toBe(first);
	expect(saysOf(answer)["says when"]).toBe("better");
	const finished = await shop.judged(shop.confirm(worktree, "6"));
	expect(finished.text.split("\n")[0]).toBe(first);
	// all committed, or named by its name: nothing to say
	expect((await shop.judged(shop.tryIt("v1"))).text).toStartWith(
		"exp:1 · v1 · it says",
	);
	expect((await shop.confirm("v1")).text).toStartWith("v1 · it says");
});

test("another commit of a version's very code is refused, and the line that adds replays to it is next", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	const same = shop.worktree("b", FIRST);
	// another commit for sure: the same files, message and second would be the very commit, made again
	git(same, "commit", "--amend", "--no-edit", "--date", "2000-01-01T00:00:00");
	const refused = await shop.tryIt(same);
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("has committed the very code of v1");
	expect(refused.next).toEqual(["gbench try v1 --replays 6"]);
	const sent = shop.sent.length;
	// the budget is the only limit
	const more = await shop.judged(shop.tryIt("v1", { replays: "21" }));
	expect(more.exit).toBe(0);
	expect(shop.sent.length - sent).toBe(6 * 2 * 18);
	expect((await shop.tryIt("v1", { replays: "0" })).exit).toBe(2);
});

test("half the pairs or more give a question nothing to read: told by question, the others judged", async () => {
	const shop = shopWith();
	mkdirSync(join(shop.folder, "readers"));
	writeFileSync(
		join(shop.folder, "readers", "draft.mjs"),
		// right on every output recorded, and on none replayed
		'export default ({ nodes: [{ output }] }) => output.reply ?? { leftOut: "no draft" };',
	);
	shop.write(`${FILE}  read: ./readers/draft.mjs\n`);
	await shop.start();
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	const worktree = shop.worktree("a", FIRST);
	const answer = await shop.judged(shop.tryIt(worktree));
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain(
		"can't tell    says when, kind (judge): the reader ./readers/draft.mjs finds nothing in any output of original and v1, though they hold something (no draft)",
	);
	// V1-12: once, the lines said on the way included
	expect(
		[...said, answer.text].join("\n").match(/finds nothing/g),
	).toHaveLength(1);
	expect(saysOf(answer).length).toBe("same");
	const finished = await shop.judged(shop.confirm(worktree, "6"));
	expect(finished.text.split("\n")[0]).toEndWith(
		"· can't tell on 6 cases no version had run on · nothing to read: says when, kind",
	);
});

test("what stops a version, each told to the agent with the line to go on with", async () => {
	const shop = shopWith();
	const none = await shop.tryIt(shop.worktree("a", FIRST));
	expect(none.text).toBe("there is no experiment yet");
	expect(none.next).toEqual(["gbench start --help"]);
	await shop.start();
	const refusals = {
		// with no price, it would pass the budget as $0
		"calls claude-haiku-5-5-next, with no price": shop.worktree(
			"unpriced",
			"Monday by claude-haiku-5-5-next",
		),
		"is not a git checkout": join(shop.folder, "..", "nowhere"),
	};
	for (const [why, worktree] of Object.entries(refusals)) {
		const sentBefore = shop.sent.length;
		const answer = await shop.tryIt(worktree);
		expect(answer.exit).toBe(2);
		expect(answer.text).toContain(why);
		expect(answer.next).toHaveLength(1);
		// T48: what a replay's calls say of models and prices stops the line at its first replay, sent alone, the
		// original's before it where there was none
		expect(shop.sent.length - sentBefore).toBeLessThanOrEqual(2);
	}
});

test("a version may call any model the budget can count: its verdict says which, beside the original's", async () => {
	const shop = shopWith();
	await shop.start();
	const same = await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	expect(same.text).not.toMatch(/^ {2}model /m);
	const dearer = await shop.judged(
		shop.tryIt(shop.worktree("b", "Monday it comes by claude-opus-5-5")),
	);
	expect(dearer.exit).toBe(0);
	expect(dearer.text).toMatch(
		/^ {2}model +v2 claude-opus-5-5, original claude-haiku-5-5$/m,
	);
});

test("T48: a call the API refused stops nothing: not billed, $0, the line says so; the price advice only for a model no table prices", async () => {
	const shop = shopWith();
	await shop.start();
	const refused = shop.worktree(
		"refused",
		"Monday it comes, thank you by claude-haiku-5-5-refused",
	);
	const answer = await shop.tryIt(refused, { only: "r1" });
	expect(answer.text).not.toContain("with no price");
	expect(answer.text).not.toContain("price it");
	expect(answer.text).toContain(
		"never answered (refused by the API, or the run cut): not billed, $0",
	);
});

test("the budget is the project's: over it nothing is sent, and the line that raises it is next; none set, the same", async () => {
	const poor = shopWith({ dollars: 0.2 });
	expect((await poor.start()).exit).toBe(0);
	const answer = await poor.tryIt(poor.worktree("a", FIRST));
	expect(answer.exit).toBe(2);
	expect(answer.next[0]).toStartWith("gbench budget ");
	expect(poor.sent).toHaveLength(0);
	// refused, it asked nothing of the experiment
	expect(poor.cases()).toEqual([]);
	const none = shopWith({ dollars: 0 });
	expect((await none.start()).exit).toBe(0);
	const refused = await none.tryIt(none.worktree("a", FIRST));
	expect(refused.exit).toBe(2);
	expect(refused.next[0]).toStartWith("gbench budget ");
	expect(none.sent).toHaveLength(0);
});

test("CLI decision 7: no judging panel asking is exit 4, the same line to go on and the agent's line named; it goes on", async () => {
	const shop = shopWith();
	shop.ways.wait = { pollMs: 5, takenMs: 40, answerMs: 4_000 };
	const said: string[] = [];
	shop.context.say = (line) => {
		// T85: said before any replay is sent, so a line past its bound still told it
		if (line.includes("judging panel"))
			said.push(`${shop.sent.length} ${line}`);
	};
	await shop.start();
	const alone = await shop.tryIt(shop.worktree("a", FIRST));
	expect(alone.exit).toBe(4);
	expect(alone.text).toContain("no judging panel asked for them");
	expect(alone.next[0]).toStartWith("gbench try ");
	// T72: a home other than the default is told to the judging panel; the default one goes unsaid
	const home = process.env.GBENCH_HOME;
	const judgeLine = home
		? `gbench judge --panel, with GBENCH_HOME=${home} in its environment`
		: "gbench judge";
	expect(alone.next[1]).toEndWith(`: ${judgeLine}`);
	expect(said[0]).toBe(
		`0   the judging panel, beside this line in a shell of its own: ${judgeLine}`,
	);
	expect((await shop.judged(shop.tryIt("v1"))).exit).toBe(0);
	expect(shop.sent).toHaveLength(36);
});

test("a question changed is asked of a version tried again, on the replays there are; the others keep their answers", async () => {
	const shop = shopWith();
	await shop.start();
	const worktree = shop.worktree("a", "Monday, 10 % off, thank you");
	await shop.judged(shop.tryIt(worktree));
	shop.write(
		FILE.replace(
			"    kind:",
			"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
		),
	);
	const started = await shop.start();
	expect(started.text).toContain("changed: facts: asked of a version when");
	expect(started.next).toEqual(["gbench try v1"]);
	const [, files] = await Promise.all([shop.tryIt(worktree), shop.judging()]);
	// only the new question's files: the others' answers on the same pairs stand
	expect(files.length).toBeGreaterThan(0);
	expect(files.every((file) => file.includes("facts"))).toBe(true);
	expect(shop.sent).toHaveLength(36);
	const verdict = await shop.tryIt(worktree);
	expect(saysOf(verdict)).toMatchObject({
		"says when": "better",
		facts: "worse",
	});
	expect(shop.records.experiments.list()).toHaveLength(1);
});

test("the version a line asks the changed question is not said to keep its earlier result (V1-28)", async () => {
	const shop = shopWith();
	await shop.start();
	const folder = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(folder));
	const asking = (name: string) =>
		shop.write(
			FILE.replace(
				"    kind:",
				`    ${name}: { yes or no: Does it promise only what it can keep? }\n    kind:`,
			),
		);
	const changed = (name: string) =>
		`the rubric changed (${name}): each version is asked it when it is tried again, on the replays kept`;
	asking("facts");
	shop.context.notes = [];
	await shop.judged(shop.tryIt("v1"));
	expect(shop.context.notes).toContain(changed("facts"));
	asking("claims-shown-not-asserted");
	shop.context.notes = [];
	// by its folder, its commit v1's: the same
	await shop.judged(shop.tryIt(folder));
	expect(shop.context.notes.join("\n")).not.toContain("until then");
	shop.records.close();
});

test("try goes on with questions changed, a start not needed: the version is judged on them, the others named, read on the questions they were asked", async () => {
	const shop = shopWith();
	shop.context.notes = [];
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	shop.write(
		FILE.replace(
			"    kind:",
			"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
		),
	);
	const sent = shop.sent.length;
	const next = await shop.judged(shop.tryIt(shop.worktree("b", "late")));
	expect(next.exit).toBe(0);
	expect(Object.keys(saysOf(next))).toContain("facts");
	expect(shop.context.notes.at(-1)).toMatch(
		/^the rubric changed \(facts\): each version is asked it when it is tried again, on the replays kept; until then v1 keeps what it came to, by the earlier rubric$/,
	);
	// v2's own replays alone
	expect(shop.sent).toHaveLength(sent + 18);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.text.split("\n")[0]).toEndWith("· earlier rubric");
	expect(shown.text).toContain("better");
	// another step is another experiment: this one goes on as it was started, said
	shop.write(
		FILE.replace("work_on: shop/write", "work_on: shop/plan").replace(
			"  cases: {}\n",
			"",
		),
	);
	const other = await shop.judged(shop.tryIt("v2"));
	expect(other.text).toStartWith("exp:1 · v2 · ");
	expect(shop.context.notes.at(-1)).toContain(
		"which is another experiment: gbench start ",
	);
});

test("a check and a reader edited ask another question: told, then asked again of every version", async () => {
	const shop = shopWith();
	const script = (folder: string, name: string, body: string) => {
		mkdirSync(join(shop.folder, folder), { recursive: true });
		writeFileSync(join(shop.folder, folder, name), body);
	};
	const check = (when: string) =>
		script(
			"checks",
			"short.mjs",
			`export const nodes = ["write"]; export default ({ nodes: [{ output }] }) => ({ pass: ${when} });`,
		);
	const reader = (text: string) =>
		script(
			"readers",
			"own.mjs",
			`export default ({ nodes: [{ output }] }) => ${text};`,
		);
	check("true");
	reader("output.reply ?? output");
	shop.write(
		`${FILE.replace("words 2-12", "./checks/short.mjs")}  read: ./readers/own.mjs\n`,
	);
	await shop.start();
	const worktree = shop.worktree("a", "Monday it comes, thank you");
	const before = await shop.judged(shop.tryIt(worktree));
	expect(saysOf(before).length).not.toBe("worse");
	const sent = shop.sent.length;
	check('!(output.reply ?? output).startsWith("Monday")');
	const again = await shop.start();
	expect(again.text).toContain("changed: length: asked of a version when");
	expect(saysOf(await shop.judged(shop.tryIt(worktree))).length).toBe("worse");
	reader('"says: " + (output.reply ?? output)');
	expect((await shop.start()).text).toContain("  changed: says when");
	const [, files] = await Promise.all([shop.tryIt(worktree), shop.judging()]);
	expect(files.length).toBeGreaterThan(0);
	expect(shop.sent).toHaveLength(sent);
});

test("another step is another experiment, which ends the first; other cases are the same one", async () => {
	const shop = shopWith({ conversations: 13 });
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const sent = shop.sent.length;
	shop.record(1);
	expect((await shop.start()).text).toStartWith("exp:1 goes on");
	await shop.judged(shop.tryIt(worktree));
	expect(shop.sent).toHaveLength(sent);
	// its runs called no model there: another step has cases of its own
	shop.write(
		FILE.replace("shop/write", "shop/send").replace("  cases: {}\n", ""),
	);
	const answer = await shop.start();
	expect(answer.text).toStartWith("exp:2 opened");
	expect(answer.text).toContain("\n  exp:1 ends, its results kept\n");
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
});

test("each experiment says the commit it was measured from, whichever is pinned now", async () => {
	const shop = shopWith();
	const originalNow = () => shop.records.versions.get("original")?.commit;
	await shop.start();
	const first = originalNow() as string;
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	// main goes on, and another experiment is measured from there
	shop.commit(shop.folder, "it comes Monday, sorry");
	const other = join(shop.folder, "other.yaml");
	shop.write(FILE, other);
	await shop.start({}, other);
	const second = originalNow() as string;
	expect(second).not.toBe(first);
	const measuredFrom = (n: number) => {
		const record = shop.records.experiments.get(n) as ExperimentRecord;
		return stateOf(shop.records, record).versions[0]?.commit;
	};
	expect([measuredFrom(1), measuredFrom(2)]).toEqual([first, second]);
	// the first file again: the first stays ended, a third opens from today's commit
	expect((await shop.start()).text).toStartWith(
		`exp:3 opened · measured from ${second.slice(0, 7)}, today's commit`,
	);
	expect([measuredFrom(1), measuredFrom(2), measuredFrom(3)]).toEqual([
		first,
		second,
		second,
	]);
});

test("disputed cases: the result with and without them", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST), { cases: "4" }));
	const [disputed] = shop.cases();
	shop.write(`${FILE}  disputed: [${disputed}]\n`);
	const answer = await shop.start();
	expect(answer.text).not.toContain("asked again");
	const verdict = await shop.tryIt(join(shop.folder, "..", "a"));
	// all won, four cases read as better; three leave the interval across none
	expect(verdict.text).toMatch(
		/says when \(judge\): worse 0 · same 0 · better 12 · 12 replays · score \+100, interval \+20 to \+100 · without the disputed cases: can't tell/,
	);
});

test("T49 item 5: replays judged before whole reads are judged again, said once, nothing replayed", async () => {
	const shop = shopWith();
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	// as drawn before T49
	for (const { n, setup } of shop.records.comparisons.of(1)) {
		const { wholeReads: _, ...before } = setup;
		shop.records.comparisons.refiled(n, before);
	}
	const sent = shop.sent.length;
	shop.context.notes = [];
	await shop.judged(shop.tryIt(worktree));
	expect(shop.context.notes).toContainEqual(
		expect.stringMatching(
			/^judged before whole reads: [1-9]\d* of \d+ replays judged again; no new replays \(/,
		),
	);
	expect(shop.sent).toHaveLength(sent);
	shop.context.notes = [];
	await shop.judged(shop.tryIt(worktree));
	expect(shop.context.notes).toEqual([]);
});

test("T55: a reader set on the whole file after judging reads every question from then on, the first ones too, never the reading they were first asked with", async () => {
	const shop = shopWith();
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	mkdirSync(join(shop.folder, "readers"));
	writeFileSync(
		join(shop.folder, "readers", "own.mjs"),
		'export default ({ nodes: [{ output }] }) => "read: " + (output.reply ?? output);',
	);
	shop.write(`${FILE}  read: ./readers/own.mjs\n`);
	await shop.start();
	shop.context.notes = [];
	await shop.judged(shop.confirm(worktree, "6"));
	const drawn = shop.records.comparisons.of(1).at(-1) as ComparisonRecord;
	const byJudges = drawn.setup.criteria.filter(
		({ grader }) => grader !== "programmatic",
	);
	expect(drawn.setup.criteria.map(({ name }) => name)).not.toContainEqual(
		expect.stringContaining("(first)"),
	);
	expect(byJudges.length).toBeGreaterThan(0);
	for (const each of byJudges) expect(each.reader).toBe("./readers/own.mjs");
	expect(
		drawn.setup.readTexts?.every(({ text }) => text.startsWith("read: ")),
	).toBe(true);
});

test("C3-2-13: a version whose outputs are the original's on every case says so: the change did not reach the output", async () => {
	const shop = shopWith();
	await shop.start();
	// a commit that changes reply.txt, not what is said: the model named is the one already used
	const same = await shop.judged(
		shop.tryIt(shop.worktree("a", `thank you, it comes Monday by ${MODEL}`)),
	);
	expect(same.exit).toBe(0);
	expect(same.text).toContain(
		"the version's outputs are identical to the original's on 6 of 6 cases: the change did not reach the output",
	);
});

test("a sentence for a name opens nothing; one already open goes on, told, and is renamed with its replays kept", async () => {
	const shop = shopWith();
	const nameIt = (see: string) =>
		shop.write(FILE.replace(/see: .*/, `see: ${see}`));
	const long = "customers learn at once when their order arrives, and why";
	nameIt(long);
	const refused = await shop.start();
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain("this one has 10 words: say it in five");
	expect(shop.records.experiments.list()).toEqual([]);
	nameIt("Replies say when orders arrive");
	expect((await shop.start()).exit).toBe(EXIT.done);
	await shop.judged(shop.tryIt("original", { cases: "2" }));
	const kept = shop.sent.length;
	nameIt(long);
	const goesOn = await shop.start();
	expect(goesOn.exit).toBe(EXIT.done);
	expect(goesOn.text).toContain("this one has 10 words");
	nameIt("Arrival day said first");
	expect((await shop.start()).text).not.toContain("words: say it");
	expect(shop.records.experiments.list()).toHaveLength(1);
	expect(
		stateOf(
			shop.records,
			shop.records.experiments.list()[0] as ExperimentRecord,
		).question,
	).toBe("Arrival day said first");
	expect(shop.records.experiments.held(1)).toHaveLength(kept);
});
