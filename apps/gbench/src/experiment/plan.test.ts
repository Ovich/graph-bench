// What `start` says before anything is spent: the file held against what was recorded, every fault at its line; which
// conversations are worked on and which held back; what they can settle; what it would ask the person.
import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { RECORD_ON_LINE } from "../lib/command-lines";
import { git } from "../lib/git-fixture";
import { Versions } from "../versions";
import { permissionsMissing } from "./permissions";
import { planOf } from "./plan";
import { FILE, MODEL, shopWith } from "./shop.fixture";
import { startVerbOf } from "./start-verb";

// each check of a file runs its readers and its checks, each in a process of its own
setDefaultTimeout(20_000);

const check = async (
	made: Parameters<typeof shopWith>[0],
	text: string = FILE,
) => {
	const shop = shopWith(made);
	shop.write(text);
	return { shop, answer: await shop.start({ "dry-run": true }) };
};

test("--dry-run: the cases, the split, what they can settle and what it costs; nothing sent, nothing kept", async () => {
	const { shop, answer } = await check({ conversations: 13, silent: [13] });
	expect(answer.exit).toBe(0);
	const { commit = "" } = Versions.refNamed(shop.folder, "main") ?? {};
	expect(answer.text.split("\n")).toEqual([
		"shop/write · 12 cases · 1 run left out, no model called there",
		"  r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11, r12",
		`  the original: this checkout's HEAD, branch main · ${commit.slice(0, 7)} "the shop"`,
		"  6 to work on: only a version that wins on all 6 can read better · 6 conversations held back: one confirmation",
		"  with 6 conversations, only a change of ±43 or more can read better or worse",
		"  better: says when · must not worsen: kind, length",
		"  costs about $0.018 for the original, then $0.018 a version; never more than the budget: left $50.00",
		"  6 cases of the 6 worked conversations × 3 replays = 18 a version, the 6 conversations held back apart, replays 4 at a time, up to 8 (adaptive)",
		// SQ14: the round in waves, what each part sends, the looks left at those held back (sequential-testing §3.2)
		"  replays: a quick look (1 case a conversation, once), then 2 waves of 3 conversations; a version that can't win stops after the wave that shows it (--full: no early stop)",
		"  1 conversation → several cases → 3 replays each",
		"  quick look 6 replays · 24 judgments · ~$0.0060; waves up to 12 replays · 48 judgments · ~$0.012",
		"  confirmations left: 1",
		`  write, send run for real on ${commit.slice(0, 7)}, the original, and on each version`,
		"  about 4 judges a version, twice that for one built on another",
	]);
	expect(answer.next[0]).toMatch(/^gbench start .*experiment\.yaml/);
	expect(shop.sent).toEqual([]);
	expect(shop.records.experiments.list()).toEqual([]);
	expect(shop.records.cases.list()).toEqual([]);
});

test("the split counts conversations, not turns: a third held back and at least six; from 6 to 11 none", async () => {
	const split = async (conversations: number, turns = 1) => {
		const { answer } = await check({
			conversations: conversations * turns,
			threadOf: (n) => `thread-${Math.ceil(n / turns)}`,
		});
		return [
			answer.exit,
			answer.text.match(/(\d+) to work on/)?.[1],
			answer.text.match(/(\d+) conversations held back/)?.[1],
		];
	};
	expect(await split(30)).toEqual([0, "20", "10"]);
	expect(await split(12)).toEqual([0, "6", "6"]);
	expect(await split(11)).toEqual([0, "11", undefined]);
	expect(await split(12, 2)).toEqual([0, "6", "6"]);
});

test("under 6 conversations it runs all the same: what they can't settle, what they are good for and how many more it takes are said first", async () => {
	const first = async (conversations: number) => {
		const { answer } = await check({ conversations });
		expect(answer.exit).toBe(0);
		return answer.text.split("\n")[0];
	};
	const few = (there: string, more: number) =>
		`${there} to work on: on so few no version can read better, nor worse. Good for reading outputs side by side, and for what a check passes or fails. ${more} more can settle one version. From 12, a third is held back, and you can try as many versions as you like: record ${more + 6} more first`;
	expect(await first(1)).toBe(few("1 conversation", 5));
	expect(await first(5)).toBe(few("5 conversations", 1));
	const { answer } = await check({
		conversations: 8,
		threadOf: (n) => `t${n % 4}`,
	});
	expect(answer.text).toStartWith("4 conversations to work on: ");
	expect(answer.text).toContain("shop/write · 8 cases from 4 conversations");
	// SQ14: fewer than the bar's least: said beside the round, none held back stood in for (sequential-testing §3.2)
	const round = answer.text
		.split("\n")
		.filter((line) =>
			/^ {2}(better can't|replays: a quick|1 conversation →|quick look|none held|confirmations)/.test(
				line,
			),
		);
	expect(round).toEqual([
		"  better can't be reached with 4 conversations at this bar",
		"  replays: a quick look (1 case a conversation, once), then 1 wave of 4 conversations; a version that can't win stops after the wave that shows it (--full: no early stop)",
		"  1 conversation → several cases → 3 replays each",
		"  quick look 4 replays · 16 judgments · ~$0.0040; waves up to 20 replays · 80 judgments · ~$0.020",
		"  none held back: new replays stand in",
	]);
});

test("what installs its packages in the bench's copy is said; packages nothing says how to install are a fault before anything is paid", async () => {
	const shop = shopWith();
	const files = {
		"langgraph.json":
			'{ "node_version": "20", "graphs": { "shop": "./g.ts:g" } }',
		"package.json": '{ "dependencies": { "zod": "4" } }',
	};
	const committed = (more: Record<string, string>) => {
		for (const [name, text] of Object.entries(more))
			writeFileSync(join(shop.folder, name), text);
		git(shop.folder, "add", ...Object.keys(more));
		git(shop.folder, "commit", "-qm", "more");
	};
	committed(files);
	const lacking = await shop.start({ "dry-run": true });
	expect(lacking.exit).toBe(2);
	expect(lacking.text).toContain(
		"line 4: work_on: the bench serves each version from a copy of its commit, where package.json's packages are to be installed, and the commit holds no lockfile",
	);
	expect((await shop.start()).exit).toBe(2);
	// there, and not committed: the copy would not have it
	writeFileSync(join(shop.folder, "package-lock.json"), "{}");
	expect((await shop.start({ "dry-run": true })).exit).toBe(2);
	committed({ "package-lock.json": "{}" });
	const right = await shop.start({ "dry-run": true });
	expect(right.exit).toBe(0);
	expect(right.text).toContain(
		"\n  its packages, in the bench's copy: npm ci (package-lock.json)\n",
	);
});

test("what it still costs, once started: nothing for an original replayed on to the final step", async () => {
	const { shop } = await check({});
	const costs = async () =>
		(await shop.start({ "dry-run": true })).text.match(/costs about \S+/)?.[0];
	expect(await costs()).toBe("costs about $0.018");
	await shop.judged(shop.start());
	expect(await costs()).toBe("costs about $0.00");
});

test("how many more to record is true by the split itself: with so many new ones a third is held back, with one fewer none", async () => {
	type Shop = ReturnType<typeof shopWith>;
	const checked = async (shop: Shop, cases: string) => {
		shop.write(FILE.replace("{ from: recording:1 }", cases));
		const { text } = await shop.start({ "dry-run": true });
		const [, more] = text.match(/record (\d+) more first/) ?? [];
		const [, held] = text.match(/(\d+) conversations held back: /) ?? [];
		return { more: more && Number(more), held: held && Number(held) };
	};
	const added = async (
		shop: Shop,
		more: number,
		casesNow: () => string,
	): Promise<void> => {
		expect(await checked(shop, casesNow())).toEqual({ more, held: undefined });
		if (more > 1) shop.record(more - 1);
		expect(await checked(shop, casesNow())).toEqual({
			more: 1,
			held: undefined,
		});
		shop.record(1);
		expect(await checked(shop, casesNow())).toEqual({
			more: undefined,
			held: 6,
		});
	};
	const recordingsOf = (shop: Shop) => () =>
		`{ from: [${shop.records.recordings.list().map((_, at) => `recording:${at + 1}`)}] }`;

	const free = shopWith({ conversations: 9 });
	// T85: the dry run says start's count beside its own, from the one count
	expect((await free.start({ "dry-run": true })).text).toContain(
		"record 3 more first, 6 once started",
	);
	await added(free, 3, recordingsOf(free));

	// started on them, all nine are worked on: said so from its first line on
	const worked = shopWith({ conversations: 9 });
	const said: string[] = [];
	worked.context.say = (line) => said.push(line);
	await worked.judged(worked.start());
	expect(said[0]).toEndWith("record 6 more first");
	await added(worked, 6, recordingsOf(worked));

	// nine worked on, two on no side yet
	const mixed = shopWith({ conversations: 9 });
	await mixed.judged(mixed.start());
	mixed.record(2);
	await added(mixed, 4, recordingsOf(mixed));

	// six worked on, three of those an earlier experiment holds back
	const held = shopWith({ conversations: 12 });
	await held.judged(held.start());
	const { tuning = [], test: kept = [] } =
		held.records.experiments.get(1)?.setup.cases ?? {};
	const threads = [...tuning, ...kept.slice(0, 3)].map(
		(name) => `thread-${name.slice(1)}`,
	);
	await added(held, 3, () => {
		const there = held.records.runs.list({ limit: 1_000 }).length;
		const since = Array.from(
			{ length: there - 12 },
			(_, at) => `thread-${at + 13}`,
		);
		return `{ from: [${[...threads, ...since].map((id) => `thread:${id}`).join(", ")}] }`;
	});
});

test("every fault against what was recorded, at once and at its line", async () => {
	const { answer } = await check(
		undefined,
		FILE.replace("shop/send", "shop/post")
			.replace("words 2-12", "wordz 10-45")
			.replace("[write, send]", "[send]")
			.replace("claude-haiku-5-5", "claude-opus-5-5")
			.concat("  disputed: [r99]\n  read: nothing-there\n"),
	);
	expect(answer.exit).toBe(2);
	expect(answer.next).toHaveLength(1);
	const lines = answer.text.split("\n");
	expect(lines[0]).toBe("experiment.yaml: 6 faults");
	expect(lines.slice(1).map((line) => line.trim().slice(0, 60))).toEqual([
		expect.stringContaining("line 3: final: no step post in shop; its steps: "),
		expect.stringContaining(
			"line 11: must not worsen › length: check wordz: no",
		),
		expect.stringContaining("line 12: may pay for: write called claude-haiku"),
		expect.stringContaining("line 13: safe to replay: write runs at every"),
		expect.stringContaining("line 14: disputed: no case r99"),
		expect.stringContaining("line 15: read: "),
	]);
});

test("two faults at one place in the file: one line, both reasons in it", async () => {
	const { answer } = await check(
		undefined,
		FILE.replace("[write, send]", '"<fill: the steps safe to run again>"'),
	);
	const at13 = answer.text
		.split("\n")
		.filter((line) => line.includes("line 13:"));
	expect(at13).toHaveLength(1);
	expect(at13[0]).toContain("fill: the steps safe to run again; ");
});

test("a graph, a recording or a file that is not there says what there is", async () => {
	const why = async (text: string) =>
		(await check(undefined, text)).answer.text;
	expect(await why(FILE.replaceAll("shop/", "store/"))).toContain(
		"line 4: work_on: no recorded run of store; the graphs with recorded runs: shop",
	);
	expect(await why(FILE.replace("recording:1", "recording:7"))).toContain(
		"line 6: cases › from: recording:7 holds no run of shop; its recordings: recording:1",
	);
	expect(await why(FILE.concat("  references: held.yaml\n"))).toContain(
		"line 14: references: held.yaml: ",
	);
	const shop = shopWith();
	writeFileSync(
		join(shop.folder, "held.yaml"),
		"r1: [Monday]\nr77: [Friday]\n",
	);
	shop.write(FILE.concat("  references: held.yaml\n"));
	expect((await shop.start({ "dry-run": true })).text).toContain(
		"held.yaml: no case r77; the cases: r1, ",
	);
});

test("conversations an earlier experiment holds back never change side: told by whom, and how many new ones it takes", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const heldBack = shop.records.experiments.get(1)?.setup.cases?.test ?? [];
	expect(heldBack).toHaveLength(8);
	const threads = (names: readonly string[]) =>
		FILE.replace(
			"{ from: recording:1 }",
			`{ from: [${names.map((name) => name.replace("r", "thread:thread-")).join(", ")}] }`,
		);
	shop.write(threads(heldBack as string[]));
	const none = await shop.start({ "dry-run": true });
	expect(none.exit).toBe(2);
	expect(none.text).toBe(
		"8 cases from 8 conversations, all held back by exp:1: none left to work on. Record new ones: 6 can settle a version",
	);
	shop.write(threads([...(heldBack as string[]), ...shop.cases().slice(0, 2)]));
	const two = await shop.start({ "dry-run": true });
	expect(two.exit).toBe(0);
	expect(two.text).toStartWith(
		"2 conversations to work on: on so few no version can read better, nor worse. Good for reading outputs side by side, and for what a check passes or fails. 4 more can settle a version\n",
	);
	expect(two.text).toContain(
		"2 to work on · 8 conversations held back: 3 confirmations",
	);
	// six new ones, beside the recording those came from
	shop.record(6);
	shop.write(FILE.replace("recording:1", "[recording:1, recording:2]"));
	const both = await shop.start({ "dry-run": true });
	expect(both.exit).toBe(0);
	expect(both.text).toContain("shop/write · 30 cases");
	// a dry run names every case it would pin
	expect(both.text).toContain("r29, r30\n");
	shop.write(
		FILE.replace("recording:1", "[recording:1, recording:2, recording:9]"),
	);
	expect((await shop.start({ "dry-run": true })).text).toContain(
		"line 6: cases › from: recording:9 holds no run of shop; its recordings: recording:1, recording:2",
	);
});

test("a thread the file names and nobody recorded, or that never came to the step, is a fault; the start of an id does for it", async () => {
	const id = (n: number) => `00${n % 2}${String(n).padStart(5, "0")}-aaaa-bbbb`;
	const shop = shopWith({ conversations: 7, threadOf: id });
	const told = async (...ids: string[]) => {
		shop.write(
			FILE.replace(
				"{ from: recording:1 }",
				`{ from: ["${ids.map((id) => `thread:${id}`).join('", "')}"] }`,
			),
		);
		return await shop.start({ "dry-run": true });
	};
	const all = [1, 2, 3, 4, 5, 6].map(id);
	expect((await told(...all)).exit).toBe(0);
	expect((await told(...all.map((each) => each.slice(0, 8)))).exit).toBe(0);
	const unknown = await told(...all, "0099-none");
	expect(unknown.exit).toBe(2);
	expect(unknown.text).toContain(
		"line 6: cases › from: no thread 0099-none; its threads: thread:",
	);
	shop.records.runs.create({
		graphId: "shop",
		name: "r99",
		runId: "run-r99",
		threadId: "idle-thread",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	expect((await told(...all, "idle-thread")).text).toContain(
		"line 6: cases › from: thread idle-thread holds no input of write",
	);
});

test("what versions are measured from is said; no such branch is a fault, and a version's own commit is told", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", "Monday it comes");
	await shop.judged(shop.tryIt(worktree));
	const commit = shop.records.versions.get("v1")?.commit.slice(0, 7);
	const line = (text: string) =>
		text.split("\n").find((each) => each.includes("the original: "));
	expect(line((await shop.start({ "dry-run": true })).text)).toMatch(
		/^ {2}the original: pinned when it started · [0-9a-f]{7} "the shop"$/,
	);
	shop.write(`${FILE}  original: a\n`);
	expect(line((await shop.start({ "dry-run": true })).text)).toBe(
		`  the original: a · ${commit} "it says: Monday it comes" · this is v1's own commit: versions would be measured against v1; name another with original: <branch or commit>`,
	);
	shop.write(`${FILE}  original: no-such\n`);
	const wrong = await shop.start({ "dry-run": true });
	expect(wrong.exit).toBe(2);
	expect(wrong.text).toContain(
		"line 14: original: no branch or commit no-such",
	);
	// another file, started from the version's own worktree with no original named
	const inside = join(worktree, "other.yaml");
	writeFileSync(inside, FILE);
	const standing = planOf(shop.records, worktree, inside);
	expect("plan" in standing && standing.plan.told[0]).toContain(
		"this checkout's HEAD, branch a",
	);
	expect("plan" in standing && standing.plan.told[0]).toContain(
		"this is v1's own commit",
	);
});

test("references that leave cases out, or that no check reads, are told and stop nothing", async () => {
	const shop = shopWith();
	const held = join(shop.folder, "held.yaml");
	writeFileSync(held, "r1: [Monday]\nr2: [Monday]\n");
	const checks = join(shop.records.project.recordsFolder, "checks");
	mkdirSync(checks, { recursive: true });
	const reading = (text: string) => {
		writeFileSync(
			join(checks, "days.mjs"),
			`export const nodes = ["write"];\nexport default (${text}) => ({ pass: true });\n`,
		);
		shop.write(
			`${FILE.replace("length: { check: words 2-12 }", "days: { check: days }")}  references: held.yaml\n`,
		);
		return shop.start({ "dry-run": true });
	};
	const told = await reading("{ nodes }");
	expect(told.exit).toBe(0);
	expect(told.text).toContain(
		"held.yaml: 2 of 12 cases covered, not r3, r4, r5, r6, r7, r8, r9, r10, r11, r12; no check here reads it",
	);
	expect((await reading("{ nodes, reference }")).text).not.toContain(
		"no check here reads it",
	);
});

test("each step has its own reader; each reader and check is tried on what was recorded, before anything is paid for", async () => {
	const shop = shopWith();
	const { recordsFolder } = shop.records.project;
	const script = (folder: "readers" | "checks", name: string, body: string) => {
		mkdirSync(join(recordsFolder, folder), { recursive: true });
		writeFileSync(join(recordsFolder, folder, `${name}.mjs`), body);
	};
	const AT_FINAL =
		'  at the final step: { better: { warm: "Which is warmer?" }, read: last }\n';
	const checked = async (more = "", file = FILE) => {
		shop.write(`${file}  read: own\n${more}`);
		return await shop.start({ "dry-run": true });
	};
	script(
		"readers",
		"own",
		"export default ({ nodes: [{ output }] }) => output.reply;",
	);
	script(
		"readers",
		"last",
		'export default ({ nodes: [{ node, output }] }) => node === "send" ? output.sent : ({ leftOut: "not what is sent" });',
	);
	const right = await checked(AT_FINAL);
	expect(right.exit).toBe(0);
	expect(right.text).not.toContain("gives nothing");
	// the final step read by the reader of the other one: no version could ever be judged on it
	const wrong = await checked(AT_FINAL.replace("last", "own"));
	expect(wrong.exit).toBe(2);
	expect(wrong.text).toContain(
		"line 15: at the final step › read: reader own gives nothing on any of the 12 outputs recorded, so no version can be judged on it; r1: reader own answered null, expected a text",
	);
	// its file does not load, or is no function; what is wrong elsewhere is told with it
	script("readers", "own", "export default 3;");
	const broken = await checked("", FILE.replace("words 2-12", "wordz 1"));
	expect(broken.text).toContain("experiment.yaml: 2 faults");
	expect(broken.text).toContain(
		"read: reader own: its default export is not a function",
	);
	script(
		"readers",
		"own",
		"export default ({ nodes: [{ output }] }) => output.reply;",
	);
	// a check that breaks on one case is told, with the case; on every one it is a fault
	const named = FILE.replace("check: words 2-12", "check: topical");
	const check = (when: string) =>
		script(
			"checks",
			"topical",
			`export const nodes = ["write"]; export default ({ sources }) => { if (${when}) throw new Error("no topic"); return { pass: true }; };`,
		);
	check('sources.topic.endsWith("r3")');
	const some = await checked("", named);
	expect(some.exit).toBe(0);
	expect(some.text).toContain(
		"check topical gives nothing on 1 of 12 as recorded: r3 (topical throws: Error: no topic)",
	);
	check("true");
	const every = await checked("", named);
	expect(every.exit).toBe(2);
	expect(every.text).toContain(
		"line 11: must not worsen › length: check topical gives nothing on any of the 12 outputs recorded, so no version can be judged on it; r1: topical throws: Error: no topic",
	);
	expect((await shop.start()).exit).toBe(2);
	expect(shop.sent).toEqual([]);
});

test("what keeps a question from any result is said first, and the line runs: nothing to win, a final step never seen after", async () => {
	const shop = shopWith();
	shop.write(
		FILE.replace(/ {2}better:\n.*\n/, "").replace("shop/send", "shop/plan"),
	);
	const facts = [
		"plan never ran after write in what is recorded: what is improved there may never be seen at the end",
		"nothing is asked under better: a version can be worse here, or lose nothing, never better",
	];
	const told = await shop.start({ "dry-run": true });
	expect(told.exit).toBe(0);
	expect(told.text.split("\n").slice(0, 2)).toEqual(facts);
	expect(told.text).toContain("\n  must not worsen: kind, length\n");
	const said: string[] = [];
	shop.context.say = (line) => said.push(line);
	expect((await shop.judged(shop.start())).exit).toBe(0);
	expect(said.slice(0, 2)).toEqual(facts);
});

test("a check and a reader named by a path are files beside the experiment's, wherever the line is run", async () => {
	const shop = shopWith();
	shop.write(
		`${FILE.replace("check: words 2-12", "check: ./checks/short.mjs 60")}  read: ./readers/own.mjs\n`,
	);
	const missing = await shop.start({ "dry-run": true });
	expect(missing.text).toContain("experiment.yaml: 2 faults");
	expect(missing.text).toContain(
		`line 11: must not worsen › length: check ./checks/short.mjs: no file ${join(shop.folder, "checks", "short.mjs")}`,
	);
	expect(missing.text).toContain(
		`line 14: read: reader ./readers/own.mjs: no file ${join(shop.folder, "readers", "own.mjs")}`,
	);
	for (const folder of ["checks", "readers"])
		mkdirSync(join(shop.folder, folder));
	writeFileSync(
		join(shop.folder, "checks", "short.mjs"),
		'export const nodes = ["write"]; export default ({ nodes: [{ output }], arg }) => ({ pass: output.reply.length < Number(arg) });',
	);
	writeFileSync(
		join(shop.folder, "readers", "own.mjs"),
		"export default ({ nodes: [{ output }] }) => output.reply;",
	);
	const right = await shop.start({ "dry-run": true });
	expect(right.exit).toBe(0);
	expect(right.text).not.toContain("gives nothing");
});

test("nothing recorded yet: every other fault is told all the same, and that the rest is right once it is", async () => {
	const shop = shopWith({ conversations: 0 });
	writeFileSync(join(shop.folder, "held.yaml"), "- not by case\n");
	shop.write(
		`${FILE.replace("words 2-12", "wordz 1")}  read: none-such\n  references: held.yaml\n  original: nowhere\n`,
	);
	const wrong = await shop.start({ "dry-run": true });
	expect(wrong.text.split("\n")).toEqual([
		"experiment.yaml: 5 faults",
		expect.stringContaining("line 4: work_on: no recorded run of shop"),
		expect.stringContaining("line 11: must not worsen › length: check wordz"),
		expect.stringContaining(
			"line 14: read: reader none-such: name its file beside this one, ./readers/none-such.mjs",
		),
		expect.stringContaining("line 15: references: held.yaml: what each case"),
		expect.stringContaining("line 16: original: no branch or commit nowhere"),
	]);
	shop.write(FILE);
	const right = await shop.start({ "dry-run": true });
	expect(right.exit).toBe(2);
	expect(right.text).toContain("experiment.yaml: 1 fault\n");
	expect(right.text).toContain(
		"nothing else is wrong in it; readers and checks not tried yet, as nothing is recorded: record conversations of shop, then the same line",
	);
	expect(right.next[0]).toBe("gbench record on --ok '<their words>'");
});

test("what would stop to ask the person: the rules Claude Code lacks, from its settings; none where it asks nothing; git only for the work folder, only what making a version needs (T72, T72b)", async () => {
	const root = mkdtempSync(join(tmpdir(), "gbench-permissions-"));
	const [folder, configFolder] = [join(root, "app"), join(root, "claude")];
	mkdirSync(join(folder, ".claude"), { recursive: true });
	mkdirSync(configFolder);
	const folders = {
		judges: "C:\\bench\\judges\\1a2b",
		work: "C:\\code\\app-work",
		typed: "../app-work",
	};
	const missing = (permissions?: unknown) => {
		writeFileSync(
			join(folder, ".claude", "settings.json"),
			JSON.stringify(permissions ? { permissions } : {}),
		);
		return permissionsMissing({ folder, configFolder }, folders);
	};
	const rules = [
		"Bash(gbench:*)",
		"Bash(git worktree add:*)",
		...["add", "commit", "diff", "status", "log", "rev-parse"].map(
			(verb) => `Bash(git -C ../app-work ${verb}:*)`,
		),
		"Read(//c/code/app-work/**)",
		"Edit(//c/code/app-work/**)",
		"Read(//c/bench/judges/1a2b/**)",
		"Edit(//c/bench/judges/1a2b/**)",
	];
	expect(missing()).toEqual(rules);
	// T96 #11: a comparison begun in the former judges' folder goes on there: it is named too
	writeFileSync(join(folder, ".claude", "settings.json"), "{}");
	expect(
		permissionsMissing(
			{ folder, configFolder },
			{ ...folders, formerJudges: "C:\\bench\\old-judges\\1a2b" },
		).slice(-2),
	).toEqual([
		"Read(//c/bench/old-judges/1a2b/**)",
		"Edit(//c/bench/old-judges/1a2b/**)",
	]);
	// nothing that reaches a remote or rewrites history
	for (const verb of [
		"push",
		"fetch",
		"pull",
		"reset",
		"rebase",
		"branch",
		"checkout",
		"clean",
	])
		expect(rules.join(" ")).not.toContain(` ${verb}`);
	expect(rules).not.toContain("Bash(git -C ../app-work:*)");
	// told as something to pass on, never as something to allow itself
	const shop = shopWith();
	const said = startVerbOf()(shop.context, {
		verb: "start",
		args: [shop.path],
		flags: { "dry-run": true },
		folder: shop.folder,
		agentConfig: configFolder,
	});
	const { text } = await said;
	expect(text).toContain(
		"to go on alone, these need the person's leave, in their settings: Bash(gbench:*), Bash(git worktree add:*), Bash(git -C ../shop-shop-work add:*), Bash(git -C ../shop-shop-work commit:*)",
	);
	expect(text).not.toMatch(/prompts off|settings\.json/);
	// a file refused tells them all the same
	shop.write(FILE.replace("shop/write", "shop/nowhere"));
	const refused = await startVerbOf()(shop.context, {
		verb: "start",
		args: [shop.path],
		flags: { "dry-run": true },
		folder: shop.folder,
		agentConfig: configFolder,
	});
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain(
		"to go on alone, these need the person's leave",
	);
	expect(missing({ allow: rules })).toEqual([]);
	// a folder above it opens it too, however its home is written; another's does not
	expect(
		missing({
			allow: [
				"Bash(gbench *)",
				"Bash(git *)",
				"Read(//c/bench/**)",
				"Read(//c/code/**)",
				"Edit(//c/code/**)",
				"Edit(//c/ben/**)",
			],
		}),
	).toEqual([rules[11] as string]);
	// run through npx, the rule names that: one of gbench alone lets nothing through
	const throughNpx = (allow: string[]) => {
		writeFileSync(
			join(folder, ".claude", "settings.json"),
			JSON.stringify({
				permissions: { allow: [...allow, "Bash(git:*)", "Read", "Edit"] },
			}),
		);
		return permissionsMissing(
			{ folder, configFolder },
			folders,
			"npx -y graph-bench@0.2.0",
		);
	};
	expect(throughNpx(["Bash(gbench:*)"])).toEqual([
		"Bash(npx -y graph-bench@0.2.0:*)",
	]);
	for (const rule of ["Bash(npx *)", "Bash(npx -y graph-bench@0.2.0:*)"])
		expect(throughNpx([rule])).toEqual([]);
	expect(missing({ allow: ["Bash(gbench:*)", "Bash(git:*)", "Read"] })).toEqual(
		[rules[9] as string, rules[11] as string],
	);
	// `(*)` opens the project's folder alone
	expect(missing({ allow: ["Bash(*)", "Read(*)", "Edit(*)"] })).toEqual(
		rules.slice(8),
	);
	expect(missing({ defaultMode: "auto" })).toEqual([]);
});

test("the uncommitted files of the folder are named, the experiment's own aside: the original is the last commit", async () => {
	const shop = shopWith();
	writeFileSync(join(shop.folder, "reply.txt"), "not committed");
	const said: string[] = [];
	shop.context.say = (each) => said.push(each);
	const checked = await shop.start({ "dry-run": true });
	const line =
		"1 file not committed: reply.txt. The original is the last commit, without it";
	expect(checked.text).toContain(line);
	await shop.judged(shop.start());
	expect(said.join("\n")).toContain(line);
});

test("the steps that run for real are those a replay comes to: the one worked on alone, where it is the final one", async () => {
	const shop = shopWith();
	shop.write(FILE.replace("final: shop/send", "final: shop/write"));
	expect((await shop.start({ "dry-run": true })).text).toMatch(
		/\n {2}write runs for real on [0-9a-f]{7}, the original, and on each version\n/,
	);
});

test("questions at the step worked on and at the final step: a line for each, the step named", async () => {
	const { answer } = await check(
		{},
		`${FILE}  at the final step: { must not worsen: { sent short: { check: words 2-20 } } }\n`,
	);
	expect(answer.text).toContain(
		"\n  at write: better: says when · must not worsen: kind, length\n  at the final step: sent short\n",
	);
});

test("a recording from before nested tasks were kept: its step calls and cases counted, said per case, the recording line next (T16)", async () => {
	const shop = shopWith({ conversations: 13 });
	const r1 = { graphId: "shop", name: "r1" };
	for (const section of [2, 3]) {
		// the step's own task and state kept three levels down, the levels above it not
		shop.records.state.addCheckpoint(r1, {
			namespace: `chapter:1|section:${section}`,
			checkpointId: `deep-c${section}`,
			step: 0,
			next: ["write"],
			values: {},
			createdAt: "2026-12-19T10:00:00Z",
		});
		shop.records.state.addTaskInput(r1, {
			taskId: `deep-${section}`,
			namespace: `chapter:1|section:${section}`,
			node: "write",
			step: 1,
			input: {},
		});
	}
	shop.write(FILE);
	const answer = await shop.start({ "dry-run": true });
	expect(answer.text).toContain(
		"shop/write · 13 cases · 2 step calls in 1 case cannot be replayed\n",
	);
	expect(answer.text).toContain(
		"\n  r1 (2 step calls): recorded before nested tasks were kept: record again\n",
	);
	expect(answer.next[0]).toBe(RECORD_ON_LINE);
});

test("V5-m8: the count heading a file's faults is the lines listed under it, two faults on one line said as such", async () => {
	const shop = shopWith();
	shop.write(
		FILE.replace(`may pay for: [${MODEL}]`, "may pay for: [<fill: models>]"),
	);
	const lines = (await shop.start({ "dry-run": true })).text.split("\n");
	const listed = lines.filter((line) => /^ {2}line \d+:/.test(line));
	expect(listed).toHaveLength(1);
	expect(lines[0]).toBe("experiment.yaml: 2 faults on 1 line");
});

test("V5-m10: the leave list writes ~ for the agent's own home alone; the bench's process home elsewhere is named whole", () => {
	const root = mkdtempSync(join(tmpdir(), "gbench-leave-"));
	const folder = join(root, "app");
	mkdirSync(join(folder, ".claude"), { recursive: true });
	const agentHome = join(root, "agent-home");
	const judgesIn = (home: string) => ({
		judges: join(home, ".graph-bench", "projects", "1a2b", "judges"),
		work: join(root, "app-work"),
		typed: "../app-work",
	});
	const whole = (path: string) =>
		`/${path.replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`)}`;
	// the agent's own home, its configuration under it: ~ is that home
	expect(
		permissionsMissing(
			{ folder, configFolder: join(agentHome, ".claude") },
			judgesIn(agentHome),
		),
	).toContain("Read(~/.graph-bench/projects/1a2b/judges/**)");
	// the bench's process home is not the agent's: never ~, the folder whole
	const named = permissionsMissing(
		{ folder, configFolder: join(agentHome, ".claude") },
		judgesIn(homedir()),
	);
	expect(named.join(" ")).not.toContain("~");
	expect(named).toContain(
		`Read(${whole(join(homedir(), ".graph-bench", "projects", "1a2b", "judges"))}/**)`,
	);
});
