// An experiment the whole way, on a made-up shop with stand-in judges: started from its file, a version tried, its verdict,
// what the same line does again, what stops it and what an edit of the file does.
import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { git } from "../lib/git-fixture";
import type { ComparisonRecord, ExperimentRecord } from "../records";
import { ReplayEnded } from "../replay";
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
	const started = await shop.judged(shop.start());
	expect(started.exit).toBe(0);
	expect(started.text).toContain("exp:1 started: Customers learn when");
	expect(started.text).toContain("$0.18 for 18 replays");
	expect(started.next).toEqual([
		expect.stringMatching(
			/^git worktree add \.\.\/shop-shop-work -b shop-shop-work [0-9a-f]{7}$/,
		),
	]);
	const answer = await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	expect(answer.exit).toBe(0);
	expect(saysOf(answer)).toEqual({
		"says when": "better",
		kind: "no loss seen",
		length: "no loss seen",
	});
	expect(answer.text).toContain(`v1 · it says: ${FIRST}`);
	// V6-2: a better result carries its score and interval, in the one score unit compare and the page say them in
	expect(answer.text).toMatch(
		/better {8}says when: 6 of 6 cases up, 0 down · score \+\d+, interval [+−]\d+ to \+\d+/,
	);
	expect(answer.text).toContain(
		// T14: inside the original's own spread it reads as the same, nothing it could hide; V6-2: its figure named
		"no loss seen  kind: 0 of 6 cases up, 0 down · the original against itself −43 to +43, 0 inside it",
	);
	expect(answer.text).toContain("cost          $0.18 · left $49.64");
	expect(answer.text).toContain(
		"the next version: change ../a, commit, then gbench try ../a",
	);
	expect(answer.next).toEqual(["gbench try ../a"]);
	expect(shop.sent).toHaveLength(36);
});

test("T47: typed in a subfolder, the next version's lines name the work folder from there", async () => {
	const shop = shopWith();
	shop.context.callerFolder = join(shop.folder, "packages", "graph-server");
	const started = await shop.judged(shop.start());
	expect(started.next).toEqual([
		expect.stringMatching(
			/^git worktree add \.\.\/\.\.\/\.\.\/shop-shop-work -b shop-shop-work [0-9a-f]{7}$/,
		),
	]);
	expect(started.text).toContain(
		"then gbench try ../../../shop-shop-work (try takes that folder, the worktree's root);",
	);
});

test("the same line again sends nothing and asks no judge; the same verdict", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	const first = await shop.judged(shop.tryIt(worktree));
	const again = await shop.tryIt(worktree);
	expect(again.text).toBe(first.text);
	expect((await shop.start()).exit).toBe(0);
	expect(shop.sent).toHaveLength(36);
});

test("cut off in the middle of its replays, the same line sends only what is missing", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	let left = 7;
	shop.ways.onReplay = () => {
		if (!left--) throw new Error("the bench ended");
	};
	await expect(shop.tryIt(worktree)).rejects.toThrow("the bench ended");
	const before = shop.sent.length;
	expect(before).toBeGreaterThanOrEqual(18 + 7);
	expect(before).toBeLessThan(36);
	shop.ways.onReplay = () => {};
	const answer = await shop.judged(shop.tryIt(worktree));
	expect(answer.exit).toBe(0);
	expect(shop.sent).toHaveLength(36);
	expect(new Set(shop.sent).size).toBe(36);
});

test("T47: a start whose replays outlast the bound answers how far they are, exit 3, the same line; that line joins them", async () => {
	const shop = shopWith();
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
	const bounded = await shop.start();
	expect(bounded.exit).toBe(EXIT.stillRunning);
	expect(bounded.text).toMatch(
		/^still under way: replaying the original · \d+ of 18 replays, (estimating…|about \d+ min left|under a minute left); the same line joins it$/,
	);
	expect(bounded.next).toEqual([gbenchLine("start", shop.path)]);
	delete shop.context.boundMs;
	const joined = await shop.judged(shop.start());
	expect(joined.exit).toBe(0);
	expect(new Set(shop.sent).size).toBe(18);
	expect(shop.sent).toHaveLength(18);
});

test("T116b: a held line says where its work is each minute, exit 3 only past its --wait, the same line with it as next", async () => {
	const shop = shopWith();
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
	const bounded = await shop.start({ wait: "3" });
	expect(bounded.exit).toBe(EXIT.stillRunning);
	expect(bounded.next).toEqual([`${gbenchLine("start", shop.path)} --wait 3`]);
	// beside start's own lines, where it is, each "minute"
	const progress = said.filter((line) => line.startsWith("still under way,"));
	expect(progress.length).toBeGreaterThanOrEqual(2);
	for (const line of progress)
		expect(line).toMatch(
			/^still under way, \d+ min: replaying the original · \d+ of 18 replays/,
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

test("T47: the dry run's count is what start sends, and what it did not send is named", async () => {
	const shop = shopWith();
	expect((await shop.start({ "dry-run": true })).text).toContain(
		"× 3 replays = 18 a version",
	);
	let left = 7;
	shop.ways.onReplay = () => {
		if (!left--) throw new Error("the bench ended");
	};
	await expect(shop.start()).rejects.toThrow("the bench ended");
	const before = shop.records.experiments.held(1).length;
	shop.ways.onReplay = () => {};
	const again = await shop.judged(shop.start());
	expect(again.text).toContain(
		` for ${18 - before} of 18 replays: ${before} in from an earlier line`,
	);
});

test("what breaks one replay stops the others before the line ends: nothing goes on being sent behind it", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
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

test("the same line twice is one, and two judging agents share its files", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const a = shop.worktree("a", FIRST);
	const [one, same, files, others] = await Promise.all([
		shop.tryIt(a),
		shop.tryIt(a),
		shop.judging(),
		shop.judging(),
	]);
	expect(same).toBe(one);
	expect(one.text).toStartWith("v1 · ");
	const other = await shop.judged(shop.tryIt(shop.worktree("b", "late")));
	expect(other.text).toStartWith("v2 · ");
	expect(saysOf(other)).toMatchObject({ "says when": "worse", kind: "worse" });
	// how often chance alone would read better is said of a better alone
	expect(one.text).toContain("that is no better would read like this");
	expect(other.text).not.toContain("would read like this");
	expect(shop.sent).toHaveLength(54);
	expect(new Set([...files, ...others]).size).toBe(
		files.length + others.length,
	);
});

test("a version built on another is judged against it too", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	const answer = await shop.judged(
		shop.tryIt(shop.worktree("b", "Monday it comes", "a")),
	);
	expect(answer.text).toContain("built on v1");
	expect(answer.text).toMatch(/says when: .* against v1: can't tell/);
	expect(answer.text).toMatch(/worse +kind: .* against v1: worse/);
	expect(answer.text).toMatch(/look at +r\d+ loses 3 of 3 on kind: "by rule"/);
	expect(answer.next[0]).toMatch(/^gbench show v2\/r\d+$/);
});

test("--only looks at one case, once, with no judge and no verdict; --until replays stops before them; --replays more", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	const [only = ""] = shop.cases();
	const look = await shop.tryIt(worktree, { only });
	expect(look.text).toContain("$0.010 for 1 replay");
	expect(look.text).toContain(FIRST);
	expect(shop.records.experiments.get(1)?.setup.versions).toEqual(["original"]);
	const read = await shop.tryIt(worktree, { until: "replays" });
	expect(read.text).toContain("no judge was asked");
	expect(
		showExperiment(shop.context, {
			verb: "show",
			args: ["v1"],
			flags: {},
			folder: shop.folder,
		}).text,
	).toMatch(
		/18 replays kept; one is read with gbench show v1\/r\d+\n {2}not judged yet$/,
	);
	expect(shop.sent).toHaveLength(18 + 18);
	// a version there is, by its name; a folder of that name that is no checkout changes nothing
	mkdirSync(join(shop.folder, "v1"));
	const more = await shop.judged(shop.tryIt("v1", { replays: "5" }));
	expect(more.exit).toBe(0);
	// five a case in all, of both
	expect(shop.sent).toHaveLength(2 * 30);
	const wrong: Record<string, string>[] = [
		{ only: "r99" },
		{ replays: "900" },
		{ until: "judges" },
	];
	for (const flags of wrong)
		expect((await shop.tryIt(worktree, flags)).exit).toBe(2);
	// more than the budget holds: refused, and the next line asks for as many as before
	expect(shop.records.experiments.get(1)?.setup.replays).toBe(5);
	const again = await shop.tryIt("v1", { replays: "900" });
	expect(again.text).toContain("over");
	expect(again.next[0]).toStartWith("gbench budget ");
	expect((await shop.tryIt("v1")).exit).toBe(0);
});

test("a version whose code fails: the failures count, against it; one that never runs is stopped early", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const answer = await shop.tryIt(shop.worktree("a", null));
	expect(answer.exit).toBe(1);
	expect(answer.text).toContain("replays all failed: Error: no reply.txt");
	expect(shop.sent.length).toBeLessThan(18 + 10);
});

test("files not committed: the commit is what runs, and the first line names it and them", async () => {
	const shop = shopWith();
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	await shop.judged(shop.start());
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
	const finished = await shop.judged(shop.confirm(worktree));
	expect(finished.text.split("\n")[0]).toBe(first);
	// all committed, or named by its name: nothing to say
	expect((await shop.judged(shop.tryIt("v1"))).text).toStartWith(
		"v1 · it says",
	);
	expect((await shop.confirm("v1")).text).toStartWith("v1 · it says");
});

test("another commit of a version's very code is refused, and the line that adds replays to it is next", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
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

test("too few to read better is said only where judges are asked, at the very bar the verdict then has", async () => {
	for (const { conversations, two, again, both } of [
		// a third held back: the versions tried ask for no more, the same outputs judged again do
		{
			conversations: 12,
			two: undefined,
			again: "judged 2 times on these outputs, that takes 7",
			both: "judged 2 times on these outputs, that takes 7",
		},
		{
			conversations: 6,
			two: "after 2 versions that takes 7",
			again: "after 2 versions, judged 2 times on these outputs, that takes 8",
			both: "after 2 versions, judged 2 times on these outputs, that takes 8",
		},
	]) {
		const shop = shopWith({ conversations });
		const heard: string[] = [];
		shop.context.say = (line) => heard.push(line);
		await shop.judged(shop.start());
		/** What is said before the verdict, held against the verdict's own bar. */
		const said = async (line: Promise<VerbAnswer>) => {
			heard.length = 0;
			const { text } = await shop.judged(line);
			const few = heard.find((each) => each.includes("can't read it"));
			const { setup } = shop.records.comparisons
				.of(1)
				.findLast(
					({ setup }) => text.startsWith(setup.b) && setup.a === "original",
				) as ComparisonRecord;
			if (few) {
				expect(few).toContain(` that takes ${setup.least}. `);
				expect(text).not.toContain("  better  ");
				expect(text).toContain(`a result needs ${setup.least}`);
				const tried = few.match(/after (\d+) version/)?.[1];
				if (tried) expect(Number(tried)).toBe(setup.tried);
				const times = few.match(/judged (\d+) times/)?.[1];
				expect(times && Number(times)).toBe(setup.judging);
				if (times) expect(text).toContain(`judged ${times} times on these`);
			}
			return few?.match(/any more: (.*)\. A worse/)?.[1];
		};
		expect(await said(shop.tryIt(shop.worktree("a", FIRST)))).toBeUndefined();
		// the verdict stands, however many are tried since
		expect(await said(shop.tryIt("v1"))).toBeUndefined();
		const other = shop.worktree("b", "it comes late, no reason");
		expect(await said(shop.tryIt(other))).toBe(two);
		const stands = await shop.tryIt("v1");
		expect(saysOf(stands)["says when"]).toBe("better");
		expect(await said(shop.tryIt("v1"))).toBeUndefined();
		// more replays: judged anew, so said; once, then that verdict stands too
		expect(await said(shop.tryIt("v1", { replays: "6" }))).toBe(again);
		expect(await said(shop.tryIt("v1"))).toBeUndefined();
		// as many are asked of every version from then on
		expect(await said(shop.tryIt("v2"))).toBe(both);
		// its judges never came: the same line says it again, at the bar it was drawn with
		heard.length = 0;
		const cut = shop.tryIt("v1", { replays: "7" });
		// nobody judging: exit 4 (CLI decision 7)
		expect((await cut).exit).toBe(4);
		const [first] = heard.filter((each) => each.includes("can't read it"));
		heard.length = 0;
		await shop.judged(shop.tryIt("v1"));
		expect(first).toBeDefined();
		expect(heard.filter((each) => each.includes("can't read it"))).toEqual([
			first as string,
		]);
	}
}, 90_000);

test("half the pairs or more give a question nothing to read: told by question, the others judged", async () => {
	const shop = shopWith();
	mkdirSync(join(shop.folder, "readers"));
	writeFileSync(
		join(shop.folder, "readers", "draft.mjs"),
		// right on every output recorded, and on none replayed
		'export default ({ nodes: [{ output }] }) => output.reply ?? { leftOut: "no draft" };',
	);
	shop.write(`${FILE}  read: ./readers/draft.mjs\n`);
	await shop.judged(shop.start());
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	const worktree = shop.worktree("a", FIRST);
	const answer = await shop.judged(shop.tryIt(worktree));
	expect(said).toContain(
		"  says when, kind: nothing to read on 18 of 18 pairs of original and v1, left out: no draft",
	);
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain(
		"can't tell    says when: nothing to read on any case",
	);
	expect(saysOf(answer).length).toBe("no loss seen");
	const finished = await shop.judged(shop.confirm(worktree));
	expect(finished.text.split("\n")[0]).toEndWith(
		"· not confirmed on the 6 conversations held back · nothing to read: says when, kind",
	);
});

test("what stops a version, each told to the agent with the line to go on with", async () => {
	const shop = shopWith();
	const none = await shop.tryIt(shop.worktree("a", FIRST));
	expect(none.text).toBe("there is no experiment yet");
	expect(none.next).toEqual(["gbench start --help"]);
	await shop.judged(shop.start());
	const refusals = {
		'which is not under "may pay for"': shop.worktree(
			"dear",
			"Monday by claude-opus-5-5",
		),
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
		// T48: what a replay's calls say of models and prices stops the line at its first replay, sent alone
		expect(shop.sent.length - sentBefore).toBeLessThanOrEqual(1);
	}
});

test("T48: a call the API refused stops nothing: not billed, $0, the line says so; the price advice only for a model no table prices", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const refused = shop.worktree(
		"refused",
		"Monday it comes, thank you by claude-haiku-5-5-refused",
	);
	const answer = await shop.tryIt(refused, { until: "replays" });
	expect(answer.text).not.toContain("with no price");
	expect(answer.text).not.toContain("prices.json");
	expect(answer.text).toContain(
		"never answered (refused by the API, or the run cut): not billed, $0",
	);
});

test("the budget is the project's: over it nothing is sent, and the line that raises it is next; none set, the same", async () => {
	const poor = shopWith({ dollars: 0.2 });
	const started = await poor.judged(poor.start());
	expect(started.exit).toBe(0);
	const answer = await poor.tryIt(poor.worktree("a", FIRST));
	expect(answer.exit).toBe(2);
	expect(answer.next[0]).toStartWith("gbench budget ");
	expect(poor.sent).toHaveLength(18);
	const none = shopWith({ dollars: 0 });
	const refused = await none.start();
	expect(refused.exit).toBe(2);
	expect(refused.next[0]).toStartWith("gbench budget ");
	expect(none.sent).toHaveLength(0);
	const checked = await none.start({ "dry-run": true });
	expect(checked.exit).toBe(0);
	expect(checked.text).toContain("started now it is refused");
});

test("CLI decision 7: no judging agent asking is exit 4, the same line to go on and the agent's line named; it goes on", async () => {
	const shop = shopWith();
	shop.ways.wait = { pollMs: 5, takenMs: 40, answerMs: 4_000 };
	const said: string[] = [];
	shop.context.say = (line) => {
		// T85: said before any replay is sent, so a line past its bound still told it
		if (line.includes("judging agent"))
			said.push(`${shop.sent.length} ${line}`);
	};
	const alone = await shop.start();
	expect(alone.exit).toBe(4);
	expect(alone.text).toContain("no judging agent asked for them");
	expect(alone.next[0]).toStartWith("gbench start ");
	// T72: a home other than the default is told to the judging agent; the default one goes unsaid
	const home = process.env.GBENCH_HOME;
	const judgeLine = home
		? `gbench judge, with GBENCH_HOME=${home} in its environment`
		: "gbench judge";
	expect(alone.next[1]).toEndWith(`: ${judgeLine}`);
	expect(said[0]).toBe(
		`0   the judging agent, beside this line in a shell of its own: ${judgeLine}`,
	);
	expect((await shop.judged(shop.start())).exit).toBe(0);
	expect(shop.sent).toHaveLength(18);
});

test("a question changed is asked again of every version, on the replays there are; the others keep their answers", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", "Monday, 10 % off, thank you");
	await shop.judged(shop.tryIt(worktree));
	shop.write(
		FILE.replace(
			"    kind:",
			"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
		),
	);
	const again = shop.start();
	const [answer, files] = await Promise.all([again, shop.judging()]);
	expect(answer.text).toContain("asked again of every version: facts");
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

test("try goes on with questions changed, a start not needed: the version is judged on them, the others named, read on the questions they were asked", async () => {
	const shop = shopWith();
	shop.context.notes = [];
	await shop.judged(shop.start());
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
		/^the questions changed \(facts\): not asked yet of original, v1; gbench start .* asks them, on the replays kept$/,
	);
	// v2's own replays alone
	expect(shop.sent).toHaveLength(sent + 18);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.text.split("\n")[0]).toEndWith("· its results from questions 1");
	expect(shown.text).toContain("better");
	// other cases are another experiment: this one goes on as it was started, said
	shop.write(FILE.replace("work_on: shop/write", "work_on: shop/plan"));
	const other = await shop.judged(shop.tryIt("v2"));
	expect(other.text).toStartWith("v2 · ");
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
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", "Monday it comes, thank you");
	const before = await shop.judged(shop.tryIt(worktree));
	expect(saysOf(before).length).not.toBe("worse");
	const sent = shop.sent.length;
	check('!(output.reply ?? output).startsWith("Monday")');
	const again = await shop.judged(shop.start());
	expect(again.text).toContain("asked again of every version: length");
	expect(saysOf(await shop.judged(shop.tryIt(worktree))).length).toBe("worse");
	reader('"says: " + (output.reply ?? output)');
	// T49: the dry run says what the changed reader asks again, on the replays kept
	const dry = await shop.start({ "dry-run": true });
	expect(dry.text).toMatch(
		/\n {2}reader changed: [1-9]\d* of \d+ judgments asked again on the replays already kept(?: \(the rest unchanged\))?; no new replays \(says when/,
	);
	const [read, files] = await Promise.all([shop.start(), shop.judging()]);
	expect(read.text).toContain("says when");
	expect(files.length).toBeGreaterThan(0);
	expect(shop.sent).toHaveLength(sent);
});

test("another step or other cases are another experiment: what was replayed is used again, the first stays to read", async () => {
	const shop = shopWith({ conversations: 13 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	const held = shop.records.experiments.get(1)?.setup.cases?.test;
	shop.write(
		FILE.replace(
			"{ from: recording:1 }",
			`{ from: [${Array.from({ length: 12 }, (_, n) => `thread:thread-${n + 1}`).join(", ")}] }`,
		),
	);
	const answer = await shop.judged(shop.start());
	expect(answer.text).toContain("exp:2 started");
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	// a conversation never changes side
	const now = shop.records.experiments.get(2)?.setup.cases?.tuning as string[];
	expect(now.filter((name) => held?.includes(name))).toEqual([]);
	const sent = shop.sent.length;
	await shop.judged(shop.tryIt(worktree));
	expect(shop.sent).toHaveLength(sent);
});

test("an earlier file started again is measured from the commit it was pinned to, whatever was pinned since", async () => {
	const shop = shopWith();
	const originalNow = () => shop.records.versions.get("original")?.commit;
	await shop.judged(shop.start());
	const first = originalNow() as string;
	const worktree = shop.worktree("a", FIRST);
	const before = await shop.judged(shop.tryIt(worktree));
	// main goes on, and another experiment is measured from there
	shop.commit(shop.folder, "it comes Monday, sorry");
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, FILE);
	await shop.judged(shop.start({}, other));
	const second = originalNow() as string;
	expect(second).not.toBe(first);
	const sent = shop.sent.length;

	const said = `the original: pinned when it started · ${first.slice(0, 7)} "the shop"`;
	expect((await shop.start({ "dry-run": true })).text).toContain(said);
	const back = await shop.judged(shop.start());
	expect(back.text).toStartWith("exp:1 goes on");
	expect(back.text).toContain(said);
	expect(originalNow()).toBe(first);
	const again = await shop.judged(shop.tryIt(worktree));
	expect(saysOf(again)).toEqual(saysOf(before));
	// what there was is what it is: nothing sent, nothing judged anew
	expect(shop.sent).toHaveLength(sent);
	// each says its own, whichever is pinned now
	const measuredFrom = (n: number) => {
		const record = shop.records.experiments.get(n) as ExperimentRecord;
		return stateOf(shop.records, record).versions[0]?.commit;
	};
	expect([measuredFrom(1), measuredFrom(2)]).toEqual([first, second]);
});

test("disputed cases: the result with and without them", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	const [disputed] = shop.cases();
	shop.write(`${FILE}  disputed: [${disputed}]\n`);
	const answer = await shop.judged(shop.start());
	expect(answer.text).not.toContain("asked again");
	const verdict = await shop.tryIt(join(shop.folder, "..", "a"));
	// six cases read as better, five cannot
	expect(verdict.text).toMatch(
		/says when: 6 of 6 cases up, 0 down · score \+100, interval \+57 to \+100 · the original against itself −43 to \+43 · without the disputed cases: can't tell/,
	);
});

test("T49 item 5: judgments made before whole reads are asked again on the kept replays, said once, nothing replayed", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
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
			/^judged before whole reads: [1-9]\d* of \d+ judgments asked again on the replays already kept; no new replays \(/,
		),
	);
	expect(shop.sent).toHaveLength(sent);
	shop.context.notes = [];
	await shop.judged(shop.tryIt(worktree));
	expect(shop.context.notes).toEqual([]);
});

test("T55: a reader set on the whole file after judging reads every question from then on, the first ones too, never the reading they were first asked with", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	mkdirSync(join(shop.folder, "readers"));
	writeFileSync(
		join(shop.folder, "readers", "own.mjs"),
		'export default ({ nodes: [{ output }] }) => "read: " + (output.reply ?? output);',
	);
	shop.write(`${FILE}  read: ./readers/own.mjs\n`);
	await shop.judged(shop.start());
	shop.context.notes = [];
	await shop.judged(shop.confirm(worktree));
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

const CUT =
	"SyntaxError: Expected ':' after property name in JSON at position 5800";

/** The original's 4th replay of one case fails `times` times, as the client's cut JSON did (T54). */
function originalFails(shop: ReturnType<typeof shopWith>, times: number) {
	const sent: string[] = [];
	shop.ways.onReplay = (id) => {
		const [, caseName = "", version, k] = id.split("/");
		if (version !== "original" || k !== "4") return;
		if (sent.length && !sent.includes(id)) return;
		sent.push(id);
		if (sent.length > times) return;
		const sample = {
			id,
			caseName,
			version,
			commit: shop.records.versions.get("original")?.commit ?? "",
			nodes: [],
			sources: null,
			calls: [],
			cost: 0,
			cache: { read: 0, write: 0 },
			ms: 1,
			failed: CUT,
		};
		throw new ReplayEnded({ kind: "crashed", sample }, CUT);
	};
	return sent;
}

test("T54: a replay failing once where its case fails nowhere else is sent again live, and the second answer kept", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const sent = originalFails(shop, 1);
	const answer = await shop.judged(
		shop.tryIt(shop.worktree("a", FIRST), { replays: "4" }),
	);
	expect(sent).toHaveLength(2);
	expect(sent[0]).toBe(sent[1] as string);
	expect(shop.records.samples.get(sent[0] as string)?.failed).toBeUndefined();
	expect(answer.text).not.toContain("fail");
	expect(answer.exit).toBe(0);
});

test("T54: failing again, it counts on its own side only, never as the project's", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const sent = originalFails(shop, 2);
	const answer = await shop.judged(
		shop.tryIt(shop.worktree("a", FIRST), { replays: "4" }),
	);
	expect(sent).toHaveLength(2);
	expect(shop.records.samples.get(sent[0] as string)?.failed).toBe(CUT);
	expect(answer.text).not.toContain("fail the same way");
	expect(answer.text).toContain(
		`fails on original only (1 of 24 replays): ${CUT}`,
	);
	expect(answer.exit).toBe(0);
});

test("T123: after a reader changed, the dry run's judgments asked again are those start asks again, one number", async () => {
	const shop = shopWith();
	mkdirSync(join(shop.folder, "readers"), { recursive: true });
	const reader = (text: string) =>
		writeFileSync(
			join(shop.folder, "readers", "own.mjs"),
			`export default ({ nodes: [{ output }] }) => ${text};`,
		);
	reader("output.reply ?? output");
	shop.write(`${FILE}  read: ./readers/own.mjs\n`);
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	reader('"says: " + (output.reply ?? output)');
	const dry = await shop.start({ "dry-run": true });
	const asked = Number(
		/reader changed: (\d+) of \d+ judgments asked again/.exec(dry.text)?.[1],
	);
	shop.context.notes = [];
	await shop.judged(shop.start());
	const again = Number(
		/reader changed: (\d+) of \d+ judgments asked again on the replays already kept(?: \(the rest unchanged\))?; no new replays/.exec(
			shop.context.notes.join("\n"),
		)?.[1],
	);
	delete shop.context.notes;
	expect(asked).toBeGreaterThan(0);
	expect(again).toBe(asked);
});

test("C3-2-13: a version whose outputs are the original's on every case says so: the change did not reach the output", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	// a commit that changes reply.txt, not what is said: the model named is the one already used
	const same = await shop.judged(
		shop.tryIt(shop.worktree("a", `thank you, it comes Monday by ${MODEL}`)),
	);
	expect(same.exit).toBe(0);
	expect(same.text).toContain(
		"the version's outputs are identical to the original's on 6 of 6 cases: the change did not reach the output",
	);
});
