// Cases are named (runs-page): written in the file before anything runs, each filled by the run the command names and by no
// other, in the list's order; a name is its graph's.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { caseVerb } from "./case-verb";
import { Overview } from "./reading/overview";
import { casesAskedOf } from "./reading/waves";
import {
	FILE,
	listOf,
	recordConversations,
	type Shop,
	type ShopMade,
	shopWith,
} from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(60_000);

const open: Shop[] = [];
const shopOf = (made?: ShopMade) => {
	const shop = shopWith(made);
	open.push(shop);
	return shop;
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

const LISTED = `  cases:
    refund-refused: { shows: "a refund past its 30 days" }
    long-document: { shows: "40 pages, two languages" }
`;
const SOONER = "thank you, Monday it comes";

const named = (shop: Shop, ...args: string[]) =>
	caseVerb(shop.context, {
		verb: "case",
		args,
		flags: {},
		folder: shop.folder,
	});
const written = (shop: Shop, list = LISTED) =>
	shop.write(FILE.replace("  cases: {}\n", list));
const running = (shop: Shop) => {
	const found = shop.records.experiments.running();
	if (!found) throw new Error("no experiment runs");
	return found;
};
const pageOf = (shop: Shop) => Overview.of(shop.records).experiments[0];

/** The two cases written, four runs there since: three of one thread, one of another. */
const withFourRuns = async () => {
	const shop = shopOf({ conversations: 0 });
	written(shop);
	const started = await shop.start();
	recordConversations(shop.records, 4, {
		threadOf: (n) => (n < 4 ? "anna0123456" : "karim012345"),
	});
	return { shop, started };
};

test("the list comes first, its cases without a run; a run counts only once its name is given it, the others nowhere", async () => {
	const { shop, started } = await withFourRuns();
	expect(started.text.split("\n").slice(0, 2)).toEqual([
		expect.stringMatching(/^exp:1 opened · .* · 0 of 2 cases have their run$/),
		"  no run yet: refund-refused, long-document: run each, then gbench case names its run",
	]);
	expect(started.next).toEqual(["gbench case"]);
	const made = shop.worktree("a", SOONER);
	const none = await shop.tryIt(made, { cases: "all" });
	expect(none.exit).toBe(2);
	expect(none.text).toStartWith(
		"no case of shop/write has its run yet: refund-refused, long-document",
	);
	expect(pageOf(shop)).toMatchObject({
		cases: 0,
		recorded: 0,
		everyCase: [
			{ case: "refund-refused", shows: "a refund past its 30 days" },
			{ case: "long-document", shows: "40 pages, two languages" },
		],
	});

	const one = await named(shop, "refund-refused", "shop/r2");
	expect(one.exit).toBe(0);
	expect(one.text).toMatch(
		/^refund-refused: shop\/r2, run 2 of 3 of thread anna0123…, .*\nexp:1: 1 of 2 cases has its run$/,
	);
	expect(one.acted).toBe(true);
	expect(pageOf(shop)).toMatchObject({ cases: 0, recorded: 1 });
	expect(pageOf(shop)?.everyCase[0]?.run).toBe("shop/r2");
	expect(pageOf(shop)?.everyCase[1]?.run).toBeUndefined();
	const tried = await shop.judged(shop.tryIt(made, { cases: "all" }));
	expect(tried.exit).toBe(0);
	expect(casesAskedOf(running(shop).setup, "v1")).toEqual(["refund-refused"]);
	expect(shop.records.cases.get(1, "refund-refused")?.sourceRun).toBe("r2");
	const stands = showExperiment(shop.context, {
		verb: "show",
		args: [],
		flags: {},
		folder: shop.folder,
	});
	expect(stands.text).toContain("no run yet: long-document");
});

test("the command alone: the list, then the threads no case names, the latest first, each run of theirs in order; whole in --json", async () => {
	const { shop } = await withFourRuns();
	await named(shop, "long-document", "shop/r4");
	const { text, next, data } = await named(shop);
	const lines = text.split("\n");
	expect(lines.slice(0, 2)).toEqual([
		"exp:1 on shop/write: 1 of 2 cases has its run",
		"  refund-refused  no run yet: a refund past its 30 days",
	]);
	expect(lines[2]).toMatch(
		/^ {2}long-document {3}shop\/r4, run 1 of 1 of thread karim012…, /,
	);
	expect(lines[3]).toBe("1 thread of shop no case names, the latest first:");
	// r1 is recorded the last
	expect(lines.slice(4)).toEqual([
		expect.stringMatching(/^ {2}anna0123… {2}shop\/r3 \d.* {2}question of r3$/),
		expect.stringMatching(/^ {13}shop\/r2 \d.* {2}question of r2$/),
		expect.stringMatching(/^ {13}shop\/r1 \d.* {2}question of r1$/),
	]);
	expect(next).toEqual(["gbench case refund-refused 'shop/<run>'"]);
	expect(data).toMatchObject({
		experiment: 1,
		cases: [
			{ case: "refund-refused", shows: "a refund past its 30 days" },
			{ case: "long-document", run: "shop/r4", thread: "karim012345" },
		],
		threads: [
			{
				thread: "anna0123456",
				runs: [
					{ run: "shop/r3", said: "question of r3" },
					{ run: "shop/r2" },
					{ run: "shop/r1" },
				],
			},
		],
	});
});

test("the page has the threads no case names, as the command says them: every one counted, whatever other graphs run; one named leaves, none are told once every case has its run", async () => {
	const { shop } = await withFourRuns();
	// another graph runs more than any page lists
	recordConversations(shop.records, 60, { graph: "other", first: 100 });
	const { data } = await named(shop);
	const { threads } = data as { threads: { runs: { said: string }[] }[] };
	const unnamed = pageOf(shop)?.unnamed;
	expect(unnamed).toMatchObject({ count: 2, running: 0 });
	expect(unnamed?.latest.map(({ thread, runs }) => [thread, runs])).toEqual([
		["karim012…", 1],
		["anna0123…", 3],
	]);
	expect(unnamed?.latest.map(({ said }) => said)).toEqual(
		threads.map(({ runs }) => runs[0]?.said ?? "").toReversed(),
	);
	recordConversations(shop.records, 30, { first: 200 });
	expect(pageOf(shop)?.unnamed?.count).toBe(32);
	expect(pageOf(shop)?.unnamed?.latest).toHaveLength(12);
	// the last goes on, the one before waits for an answer
	const nth = (n: number) => ({ graphId: "shop", name: `r${n}` });
	shop.records.runs.update(nth(201), { status: "running" });
	shop.records.runs.update(nth(202), {
		status: "running",
		threadStatus: "interrupted",
		interrupt: { kind: "dynamic", node: "send", payload: "Send it?" },
	} as never);
	expect(pageOf(shop)?.unnamed?.running).toBe(1);
	expect(pageOf(shop)?.unnamed?.latest.slice(-2)).toMatchObject([
		{ is: "interrupted" },
		{ is: "running" },
	]);
	await named(shop, "refund-refused", "shop/r2");
	expect(pageOf(shop)?.unnamed?.count).toBe(31);
	await named(shop, "long-document", "shop/r4");
	expect(pageOf(shop)?.unnamed).toBeUndefined();
});

test("a thread whose earlier run fills a case is told, though that run is from before the experiment opened", async () => {
	const threadOf = () => "anna0123456";
	const shop = shopOf({ conversations: 1, threadOf });
	written(shop);
	await shop.start();
	expect(pageOf(shop)?.unnamed).toBeUndefined();
	recordConversations(shop.records, 1, { first: 1, threadOf });
	expect(pageOf(shop)?.unnamed).toMatchObject({ count: 1 });
	await named(shop, "refund-refused", "shop/r1");
	expect(pageOf(shop)?.recorded).toBe(1);
	expect(pageOf(shop)?.unnamed).toBeUndefined();
});

test("every case filled, the next line is the page's step: a budget where none is set, else the original's replays", async () => {
	for (const [dollars, line] of [
		[0, "gbench budget 15 --ok '<their words>'"],
		[50, "gbench try original --cases all"],
	] as const) {
		const shop = shopOf({ conversations: 2, dollars });
		const list = listOf(["r1", "r2"]);
		written(shop, list.replace(", run: shop/r2", ""));
		// one still empty comes first, on the page and here, a budget set or not
		const started = await shop.start();
		expect(started.next).toEqual(["gbench case r2 'shop/<run>'"]);
		expect(started.text).toContain("no run yet: r2");
		expect(pageOf(shop)?.yourTurn).toBeUndefined();
		const filled = await named(shop, "r2", "shop/r2");
		expect(filled.text).toEndWith("exp:1: 2 cases");
		expect(filled.next).toEqual([line]);
		expect((await named(shop)).next).toEqual([line]);
		expect((await shop.start()).next).toEqual([line]);
		const stands = showExperiment(shop.context, {
			verb: "show",
			args: [],
			flags: {},
			folder: shop.folder,
		});
		expect(stands.next).toContain(line);
		expect(pageOf(shop)?.yourTurn?.kind).toBe(dollars ? undefined : "budget");
	}
});

test("two threads whose ids begin the same are said by as much as tells them apart", async () => {
	const shop = shopOf({ conversations: 0 });
	written(shop);
	await shop.start();
	recordConversations(shop.records, 2, {
		threadOf: (n) => (n < 2 ? "01a2ab09-d5e2-7313" : "01a2ab09-d5e3-7029"),
	});
	const { text } = await named(shop);
	expect(text).toContain("  01a2ab09-d5e2…  shop/r1");
	expect(text).toContain("  01a2ab09-d5e3…  shop/r2");
});

test("several at once, all or none, each with its reason", async () => {
	const { shop } = await withFourRuns();
	const refused = await named(
		shop,
		"refund-refused=shop/r1",
		"long-document=shop/r1",
	);
	expect(refused.exit).toBe(2);
	expect(refused.text).toBe(
		"none is taken:\nlong-document: shop/r1 is refund-refused's already: a run fills one case",
	);
	expect(pageOf(shop)?.recorded).toBe(0);
	const why = async (...args: string[]) => (await named(shop, ...args)).text;
	expect(await why("other", "shop/r1")).toBe(
		"other: not in the file's list: refund-refused, long-document",
	);
	expect(await why("long-document", "shop/r9")).toBe(
		"long-document: there is no run shop/r9",
	);
	expect(await why("long-document", "bank/r1")).toBe(
		"long-document: bank/r1 is a run of bank, and the experiment works on shop",
	);
	expect(await why("long-document")).toStartWith(
		"gbench case <name> <graph>/<run>, or several at once",
	);
	const both = await named(
		shop,
		"refund-refused=shop/r1",
		"long-document=shop/r4",
	);
	expect(both.exit).toBe(0);
	expect(pageOf(shop)?.recorded).toBe(2);
});

test("a run still going, failed or without its model calls fills no case, with why", async () => {
	const { shop } = await withFourRuns();
	const r1 = { graphId: "shop", name: "r1" };
	const whyNow = async (run: string) =>
		(await named(shop, "long-document", run)).text;
	shop.records.runs.update(r1, { status: "running" } as never);
	expect(await whyNow("shop/r1")).toBe(
		"long-document: shop/r1 can't be replayed: it is still running: name it once it ended",
	);
	shop.records.runs.update(r1, { status: "error" } as never);
	expect(await whyNow("shop/r1")).toEndWith("can't be replayed: it failed");
	shop.record(1, undefined, undefined, true);
	expect(await whyNow("shop/r5")).toContain("its model calls were not kept");
});

test("another run may take a case until a version ran on it; from then on it is another case", async () => {
	const { shop } = await withFourRuns();
	await named(shop, "refund-refused", "shop/r1");
	const other = await named(shop, "refund-refused", "shop/r2");
	expect(other.exit).toBe(0);
	expect(other.text).toMatch(/^refund-refused: .*; instead of shop\/r1\n/);
	const again = await named(shop, "refund-refused", "shop/r2");
	expect(again.text).toContain("; it had it already");
	expect(again.acted).toBeUndefined();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "all" }));
	const refused = await named(shop, "refund-refused", "shop/r3");
	expect(refused.exit).toBe(2);
	expect(refused.text).toMatch(
		/^refund-refused: filled by shop\/r2, and \S.* in exp:1 ran on it: another run is another case, with a name of its own$/,
	);
});

test("a run written in the file does as the command does; the two in disagreement are refused, both named", async () => {
	const { shop } = await withFourRuns();
	const withRun = (run: string) =>
		LISTED.replace('days" }', `days", run: ${run} }`);
	written(shop, withRun("shop/r1"));
	expect((await shop.start()).text).toContain("1 of 2 cases has its run");
	expect(shop.records.cases.get(1, "refund-refused")?.sourceRun).toBe("r1");
	expect((await named(shop, "refund-refused", "shop/r2")).text).toBe(
		"refund-refused: its line in the file says run: shop/r1: change it there, or take it out",
	);
	written(shop, withRun("shop/r2"));
	const refused = await shop.start();
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain(
		"line 7: cases › refund-refused: run: shop/r2 here, and it is filled by shop/r1",
	);
	// the command says the same run as the file: that settles it
	written(shop, withRun("shop/r1"));
	expect((await named(shop, "refund-refused", "shop/r1")).exit).toBe(0);
});

test("a line taken out counts nowhere, in the versions' results either; back, all of it counts again, nothing sent or judged anew", async () => {
	const shop = shopOf({ conversations: 4 });
	await shop.start();
	const made = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(made, { cases: "all" }));
	const sent = shop.sent.length;
	const counted = () => {
		const page = pageOf(shop);
		return [
			page?.cases,
			page?.recorded,
			page?.versions.at(-1)?.stands?.length,
			page?.comparisons[0]?.verdicts[0]?.n,
		];
	};
	const before = counted();
	expect(before).toEqual([4, 4, 4, 4]);
	written(shop, listOf(["r1", "r2", "r4"]));
	await shop.start();
	expect(counted()).toEqual([3, 3, 3, 3]);
	const without = await shop.tryIt("v1");
	expect(without.text).toContain("on 3 cases");
	expect(shop.sent).toHaveLength(sent);
	shop.write(FILE);
	const back = await shop.tryIt("v1");
	expect(back.text).toContain("on 4 cases");
	expect(counted()).toEqual(before);
	expect(shop.sent).toHaveLength(sent);
});

test("a count takes them in the list's order, whatever the order they ran in", async () => {
	const shop = shopOf({ conversations: 5 });
	written(shop, listOf(["r4", "r2", "r5", "r1"]));
	await shop.start();
	const made = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(made, { cases: "2" }));
	expect(casesAskedOf(running(shop).setup, "v1")).toEqual(["r4", "r2"]);
	written(shop, listOf(["r1", "r4", "r2", "r5"]));
	await shop.judged(shop.tryIt("v1", { cases: "3" }));
	expect(casesAskedOf(running(shop).setup, "v1").toSorted()).toEqual([
		"r1",
		"r2",
		"r4",
	]);
});

test("a name is its graph's: the next experiment that lists it has its run, said, with how to have a fresh one", async () => {
	const { shop } = await withFourRuns();
	await named(shop, "refund-refused", "shop/r1");
	await shop.finish();
	const next = await shop.start();
	expect(next.text).toStartWith("exp:2 opened");
	expect(next.text).toContain("1 of 2 cases has its run");
	expect(next.text).toContain(
		"\n  refund-refused: filled since exp:1, by shop/r1\n  for a fresh run of one, give it another name\n",
	);
	expect((await named(shop)).text).toContain(
		"\n  refund-refused: filled since exp:1, by shop/r1\n",
	);
	// the same name on another graph is another case
	const [mine] = shop.records.cases.ofGraph("shop", "refund-refused");
	if (!mine) throw new Error("not filled");
	shop.records.cases.fill({ ...mine, graph: "bank", sourceRun: "r7" });
	expect(shop.records.cases.get(2, "refund-refused")?.sourceRun).toBe("r1");
});

test("the list alone is read while a line is at work: a question changed in the file waits, another step is refused", async () => {
	const { shop } = await withFourRuns();
	const asked = running(shop).setup.rubric;
	written(shop, `${LISTED}    late: { shows: "said late" }\n`);
	shop.write(
		FILE.replace(
			"  cases: {}\n",
			`${LISTED}    late: { shows: "said late" }\n`,
		).replace("words 2-12", "words 3-9"),
	);
	expect((await named(shop, "late", "shop/r4")).text).toContain(
		"1 of 3 cases has its run",
	);
	expect(running(shop).setup.rubric).toEqual(asked);
	expect(running(shop).setup.file.read.mustNotWorsen).toContainEqual(
		expect.objectContaining({ check: "words 2-12" }),
	);
	written(shop, LISTED);
	shop.write(
		FILE.replace("  cases: {}\n", LISTED).replace("shop/write", "shop/plan"),
	);
	const other = await named(shop, "long-document", "shop/r4");
	expect(other.exit).toBe(2);
	expect(other.text).toContain("asks for another experiment than exp:1 now");
});

test("a file that can't be read hides no run: the list as it was last read, the fault beside it; only a case named into it is refused", async () => {
	const { shop } = await withFourRuns();
	await named(shop, "refund-refused", "shop/r1");
	const before = await named(shop);
	written(shop, "  cases: { from: recording:1 }\n");
	const fault = "line 6: cases › from: a run is a case only by its name now";
	const list = await named(shop);
	expect(list.exit).toBe(0);
	expect(list.text).toContain(fault);
	expect(list.text).toEndWith(before.text);
	expect(list.data).toEqual(before.data);
	// what the list would say next writes in the file too
	expect(list.next).toEqual(["gbench start --help"]);
	const into = await named(shop, "long-document", "shop/r4");
	expect(into.exit).toBe(2);
	expect(into.text).toContain(fault);
	expect((await named(shop)).data).toEqual(before.data);
	// another step asked in it, and a run it names that isn't there: said beside the list too
	shop.write(
		FILE.replace("  cases: {}\n", LISTED).replace("shop/write", "shop/plan"),
	);
	const moved = await named(shop);
	expect(moved.text).toContain("asks for another experiment than exp:1 now");
	expect(moved.text).toEndWith(before.text);
	written(shop, `${LISTED}    late: { run: shop/r99 }\n`);
	const lost = await named(shop);
	expect(lost.text).toContain("late: ");
	expect(lost.text).toEndWith(before.text);
});

test("one broken file stops nothing of another: the experiment that runs is listed, filled and started again", async () => {
	const { shop } = await withFourRuns();
	const other = `${shop.path}.other.yaml`;
	shop.write(FILE.replace("  cases: {}\n", LISTED), other);
	expect((await shop.start({}, other)).exit).toBe(0);
	written(shop, "  cases: { from: recording:1 }\n");
	const filled = await named(shop, "long-document", "shop/r4");
	expect(filled.exit).toBe(0);
	const list = await named(shop);
	expect(list.text).toStartWith("exp:2 on shop/write: 1 of 2 cases");
	expect((await shop.start({}, other)).exit).toBe(0);
	expect((await shop.finish()).exit).toBe(0);
});

test("a file from before its cases were named is refused at its line, with the list to write there", async () => {
	const shop = shopOf({ conversations: 2 });
	await shop.start();
	written(shop, "  cases: { from: recording:1 }\n");
	const refused = await shop.start();
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain(
		"line 6: cases › from: a run is a case only by its name now",
	);
	expect(refused.text).toEndWith(
		`the cases of exp:1, to write there instead:
  cases:
    r1: { shows: "…", run: shop/r1 }
    r2: { shows: "…", run: shop/r2 }`,
	);
});
