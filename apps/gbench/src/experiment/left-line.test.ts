// A line typed while another is at work begins at once, and the other is left as it is: its caller answered, nothing more of
// it sent or judged, what it has out kept, and picked up later with nothing sent twice.
import { expect, setDefaultTimeout, test } from "bun:test";
import { Compare } from "../compare";
import { Checkouts } from "../instance/checkouts";
import type { InstanceContext } from "../instance/verb-routes";
import { judgeVerbOf } from "./judge-verb";
import { Overview } from "./reading/overview";
import { WorkNow } from "./reading/work-now";
import { answerJudgeFile, shopWith } from "./shop.fixture";
import { Work } from "./work";

// git runs several times a version
setDefaultTimeout(30_000);

const FIRST = "Monday it comes, thank you";

/** The files a judging panel is handed now. */
const handed = async (shop: ReturnType<typeof shopWith>): Promise<string[]> => {
	const { data } = await judgeVerbOf({ answerMs: 3_000, startMs: 100 })(
		shop.context,
	);
	return (data as { files?: string[] }).files ?? [];
};

/** Replays held until let go, each told when it is sent. */
function heldReplays(shop: ReturnType<typeof shopWith>) {
	const gate = { out: 0, release: () => {}, isOpen: false };
	const open = new Promise<void>((resolve) => {
		gate.release = () => {
			gate.isOpen = true;
			resolve();
		};
	});
	const given = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = given?.(records, reach);
		if (!sender) throw new Error("the shop has its sender");
		return {
			...sender,
			replay: async (target, found, id) => {
				if (!gate.isOpen && id.includes("/v1/")) {
					gate.out++;
					await open;
				}
				return sender.replay(target, found, id);
			},
		};
	};
	return gate;
}

test("a line left while its server was starting sends nothing: the server is another line's by then", async () => {
	const shop = shopWith();
	await shop.start();
	const given = shop.ways.sender;
	let other: Promise<unknown> = Promise.resolve();
	let isTyped = false;
	shop.ways.sender = (records, reach) => {
		const sender = given?.(records, reach);
		if (!sender) throw new Error("the shop has its sender");
		return {
			...sender,
			check: async (version, cases) => {
				const target = await sender.check(version, cases);
				if (version === "v1" && !isTyped) {
					isTyped = true;
					other = shop.tryIt(shop.worktree("b", "late"));
				}
				return target;
			},
		};
	};
	await shop.tryIt(shop.worktree("a", FIRST), { cases: "6" });
	await other;
	expect(shop.sent.filter((id) => id.includes("/v1/"))).toEqual([]);
	Work.stop(shop.records);
});

// one question of the two is answered: no replay is judged whole
test("left mid-judging: its caller is answered, its answers read as they are, its files handed to nobody; picked up, only what is left is judged", async () => {
	const shop = shopWith();
	await shop.start();
	const one = shop.tryIt(shop.worktree("a", FIRST), { cases: "6" });
	const files = await handed(shop);
	// the original's own are any version's: only v1's are left with their judges
	const own = shop.records.comparisons
		.of(1)
		.filter(({ setup }) => setup.a === setup.b)
		.flatMap(({ setup }) => setup.files.map(({ path }) => path));
	const ofIt = files.filter((file) => !own.includes(file));
	const inTime = ofIt.filter((file) => file.includes("says-when"));
	const its = [...own, ...(inTime.length ? inTime : ofIt.slice(0, -1))];
	for (const file of its) answerJudgeFile(file);
	Compare.readJudgesNow(shop.records);
	const began = performance.now();
	const other = shop.tryIt(shop.worktree("b", "late"));
	const left = await one;
	expect(performance.now() - began).toBeLessThan(1_500);
	expect(left.exit).toBe(0);
	expect(left.text).toMatch(
		/^stopped, another line was typed, and nothing more of it is sent: judging v1 · 0 of 18 replays judged.*; gbench try v1 --cases 6 picks it up$/,
	);
	expect(left.next).toEqual(["gbench try v1 --cases 6"]);
	// what is in reads as a result, beside its count, stopped and never at work
	const [shown] = Overview.of(shop.records).experiments;
	const v1 = shown?.versions.find(({ name }) => name === "v1");
	expect(v1?.progress).toBeUndefined();
	expect(v1?.stage?.words).toMatch(
		/^judging v1 · \d+ of \d+ replays judged, stopped$/,
	);
	const comparison = shown?.comparisons.find(({ b }) => b === "v1");
	expect(
		comparison?.verdicts.some(({ standing }) => standing !== "not judged yet"),
	).toBe(true);
	// the judges are handed the new line's alone
	const next = await handed(shop);
	const ofV1 = new Set(
		shop.records.comparisons
			.of(1)
			.filter(({ setup }) => setup.b === "v1")
			.flatMap(({ setup }) => setup.files.map(({ path }) => path)),
	);
	expect(next.length).toBeGreaterThan(0);
	expect(next.filter((file) => ofV1.has(file))).toEqual([]);
	for (const file of next) answerJudgeFile(file);
	expect((await shop.judged(other)).text).toStartWith("exp:1 · v2 · ");
	expect(
		await judgeVerbOf({ answerMs: 2_000, startMs: 50 })(shop.context),
	).toMatchObject({ exit: 0, text: "nothing left to judge" });
	// picked up: no replay, the answers in stand, the files its judges had are answered late and read
	const sent = shop.sent.length;
	for (const file of files.filter((each) => !its.includes(each)))
		answerJudgeFile(file);
	const again = await shop.judged(shop.tryIt("v1"));
	expect(again.exit).toBe(0);
	expect(again.text).toStartWith("exp:1 · v1 · ");
	expect(shop.sent).toHaveLength(sent);
	expect(
		shop.records.comparisons.of(1).filter(({ setup }) => setup.b === "v1"),
	).toHaveLength(1);
});

test("left mid-replay: no more is sent, what is out is kept once back, and the same version picked up sends the rest alone", async () => {
	const shop = shopWith();
	await shop.start();
	const gate = heldReplays(shop);
	const one = shop.tryIt(shop.worktree("a", FIRST), { cases: "6" });
	while (!gate.out) await Bun.sleep(5);
	const other = shop.judged(shop.tryIt(shop.worktree("b", "late")));
	const left = await one;
	expect(left.exit).toBe(0);
	expect(left.text).toContain("replaying v1 · 0 of 18 replays");
	// the new line replays and is judged while the other's is still out
	expect((await other).text).toStartWith("exp:1 · v2 · ");
	expect(gate.out).toBe(1);
	expect(Work.inFlight(shop.records)).toBe(1);
	// picked up while it is still out: it is waited for, never sent again
	const again = shop.judged(shop.tryIt("v1"));
	await Bun.sleep(100);
	expect(gate.out).toBe(1);
	gate.release();
	expect((await again).exit).toBe(0);
	const its = shop.sent.filter((id) => id.includes("/v1/"));
	expect(its).toHaveLength(18);
	expect(new Set(its).size).toBe(18);
	expect(Work.inFlight(shop.records)).toBe(0);
});

test("finish leaves the line at work too, and the experiment it ended goes on when tried again", async () => {
	const shop = shopWith();
	await shop.start();
	const one = shop.tryIt(shop.worktree("a", FIRST), { cases: "6" });
	const files = await handed(shop);
	const ended = await shop.finish();
	expect(ended.exit).toBe(0);
	expect((await one).exit).toBe(0);
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	expect(Work.isUnderway(shop.records)).toBe(false);
	for (const file of files) answerJudgeFile(file);
	expect((await shop.judged(shop.tryIt("v1"))).text).toStartWith(
		"exp:1 · v1 · ",
	);
});

test("--replays 1: one a case for that version; the next has its own; more again later", async () => {
	const shop = shopWith();
	await shop.start();
	const answer = await shop.judged(
		shop.tryIt(shop.worktree("a", FIRST), { cases: "6", replays: "1" }),
	);
	expect(answer.exit).toBe(0);
	expect(shop.sent).toHaveLength(12);
	const { setup } = shop.records.comparisons.of(1).at(-1) ?? {};
	expect(setup?.pairs).toHaveLength(6);
	const [shown] = Overview.of(shop.records).experiments;
	expect(shown?.versions.map(({ stage }) => stage?.words)).toEqual([
		"original replayed",
		"v1 judged",
	]);
	await shop.judged(shop.tryIt(shop.worktree("b", "late")));
	// three a case where nothing is said, the original's two more with them
	expect(shop.sent).toHaveLength(12 + 18 + 12);
	await shop.judged(shop.tryIt("v1", { replays: "3" }));
	expect(shop.sent).toHaveLength(42 + 12);
});

test("a bench waiting on its judges alone holds back no stop nor another build; a replay out does", async () => {
	const shop = shopWith();
	const page = { ...shop.context } as InstanceContext;
	const checkouts = new Checkouts(page, () => ({
		stop: () => {},
		startAttached: Promise.resolve(),
	}));
	await shop.start();
	const gate = heldReplays(shop);
	const folder = shop.worktree("a", FIRST);
	const line = checkouts.answer(shop.folder, "try", (context) => {
		shop.context.holdFor = context.holdFor as NonNullable<
			typeof context.holdFor
		>;
		return shop.tryIt(folder, { cases: "6" });
	});
	while (!gate.out) await Bun.sleep(5);
	expect(checkouts.sending()).toEqual([shop.folder]);
	gate.release();
	const files = await handed(shop);
	expect(files.length).toBeGreaterThan(0);
	expect(checkouts.sending()).toEqual([]);
	for (const file of files) answerJudgeFile(file);
	await shop.judged(line);
});

test("a version's server still starting is before its replays, never one late; a replay out ends that", async () => {
	const { records, context } = shopWith();
	const go = Promise.withResolvers<void>();
	const line = Work.done(context, "gbench try a", async () => {
		Work.says(records, "v1: starting its server");
		await go.promise;
		return { text: "done", exit: 0, next: [] } as never;
	});
	await Bun.sleep(5);
	expect(WorkNow.isBeforeReplays(records)).toBe(true);
	const back = Work.sent(records, "a", {
		n: 1,
		version: "v1",
		caseName: "r1",
		k: 1,
	});
	expect(WorkNow.isBeforeReplays(records)).toBe(false);
	back();
	Work.says(records, "replaying v1");
	expect(WorkNow.isBeforeReplays(records)).toBe(false);
	go.resolve();
	await line;
});
