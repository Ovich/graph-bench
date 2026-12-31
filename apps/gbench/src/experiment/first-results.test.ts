// A result from the first case on (runs-cases-waves, rules 4 to 8): replays alone while nothing is asked, how many went
// better or worse, its interval and its word on any number of cases; picked ones counted; the original alone; and no result
// that keeps a version from being worked on, measured against or confirmed.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import type { VerbAnswer } from "@graph-bench/contracts";
import {
	replayPairResponse,
	versionReplaysResponse,
} from "../instance/reading/experiment-detail";
import type { Wave } from "../records";
import { fileListing } from "../records/recorded-fixture";
import { Overview } from "./reading/overview";
import { addedByWave, pickedOf } from "./reading/waves";
import { FILE, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

setDefaultTimeout(30_000);

const open: Shop[] = [];
const started = async (
	file = FILE,
	made: Parameters<typeof shopWith>[0] = {},
) => {
	const shop = shopWith(made);
	open.push(shop);
	shop.write(file);
	const answer = await shop.start();
	expect(answer.exit).toBe(0);
	return shop;
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

const SOONER = "thank you, Monday it comes";
const LATER = "it comes, thank you, on a Monday";
const QUESTIONS = FILE.slice(
	FILE.indexOf("  better:"),
	FILE.indexOf("  safe to replay"),
);
/** The file with no question written yet, the draft's own left to fill. */
const NO_QUESTION = FILE.replace(
	QUESTIONS,
	'  better:\n    "<fill: a name>": "<fill: which of two is better>"\n',
);
const linesOf = ({ text }: VerbAnswer) => text.split("\n");
const show = (shop: Shop, typed: string) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [typed],
		flags: {},
		folder: shop.folder,
	});
const seen = (shop: Shop) => {
	const [shown] = Overview.experimentsOf(shop.records);
	if (!shown) throw new Error("no experiment shown");
	return shown;
};
const versionSeen = (shop: Shop, version: string) =>
	seen(shop).versions.find(({ name }) => name === version);

test("rule 4: a case is picked where it was named for this very version: drawn by a count it is not, whoever named it before", () => {
	const wave = (at: string, cases: string[], picked?: true): Wave => ({
		at,
		cases,
		replays: 3,
		...(picked ? { picked } : {}),
	});
	const setup = {
		file: fileListing(["r1", "r2", "r9"]),
		versions: ["original", "v1", "v2", "v3"],
		asked: {
			v1: { waves: [wave("1", ["r1", "r2"]), wave("2", ["r2", "r9"], true)] },
			// a count drew it for v2 before anybody named it, for v3 after
			v2: { waves: [wave("1", ["r9"])] },
			v3: { waves: [wave("3", ["r1", "r2", "r9"])] },
		},
	};
	expect(pickedOf(setup, "v1")).toEqual(["r9"]);
	expect(pickedOf(setup, "v2")).toEqual([]);
	expect(pickedOf(setup, "v3")).toEqual([]);
	expect(pickedOf(setup, "original")).toEqual([]);
	expect(addedByWave(setup, "v1").at(-1)).toEqual([
		{ case: "r9", from: 0, to: 3, picked: true },
	]);
});

test("rule 4: a loss named after it was drawn stays in the count; so does one picked first", async () => {
	const shop = await started();
	const worse = shop.worktree("a", LATER);
	await shop.judged(shop.tryIt(worse, { cases: "6" }));
	const named = await shop.judged(
		shop.tryIt("v1", { cases: "r1", replays: "4" }),
	);
	expect(linesOf(named)[0]).toEndWith(
		" · on 6 cases, 3 to 4 replays, against the original",
	);
	expect(named.text).toMatch(
		/worse +says when \(judge\): worse 19 · same 0 · better 0 · 19 replays/,
	);

	const other = await started();
	await other.judged(
		other.tryIt(other.worktree("b", SOONER), { cases: "r12", replays: "4" }),
	);
	const beside = await other.judged(other.tryIt("v1", { cases: "all" }));
	expect(linesOf(beside)[0]).toEndWith(
		" · on 12 cases, 1 of them picked, 3 to 4 replays, against the original",
	);
	expect(beside.text).toMatch(
		/better +says when \(judge\): worse 0 · same 0 · better 37 · 37 replays/,
	);
	expect(
		seen(other).comparisons[0]?.verdicts.find(
			({ reading }) => reading === "says when",
		),
	).toMatchObject({ n: 12, went: { better: 37, same: 0, worse: 0 } });
});

test("rules 4 and 5: one picked case says how its replays went, its score and its interval; how to do more is told", async () => {
	const shop = await started();
	const answer = await shop.judged(
		shop.tryIt(shop.worktree("a", SOONER), { cases: "r2" }),
	);
	expect(linesOf(answer).slice(0, 2)).toEqual([
		`exp:1 · v1 · it says: ${SOONER} · on r2, picked, 3 replays, against the original`,
		"  can't tell    says when (judge): worse 0 · same 0 · better 3 · 3 replays · score +100, interval −100 to +100",
	]);
	expect(answer.next).toContain("gbench try v1 --cases 7");
	expect(answer.next.at(-1)).toBe(
		"more on it: gbench try v1 --cases r2 --replays '<n>'",
	);
	expect(
		seen(shop).comparisons[0]?.verdicts.find(
			({ reading }) => reading === "says when",
		),
	).toMatchObject({
		standing: "no clear difference",
		went: { better: 3, same: 0, worse: 0 },
	});
	expect(show(shop, "exp:1").text).toContain("can't tell says when");
});

test("rule 5: five cases give a word and a band as six do", async () => {
	const shop = await started();
	const five = await shop.judged(
		shop.tryIt(shop.worktree("a", SOONER), { cases: "5" }),
	);
	expect(five.text).toMatch(
		/better +says when \(judge\): worse 0 · same 0 · better 15 · 15 replays · score \+100, interval \+\d+ to \+100/,
	);
	const itself = versionSeen(shop, "original")?.itself;
	expect(itself?.length).toBe(3);
	for (const { spread } of itself ?? []) expect(spread).toBeDefined();
	const six = await shop.judged(shop.tryIt("v1", { cases: "6" }));
	expect(six.text).toMatch(
		/better +says when \(judge\): worse 0 · same 0 · better 18 · 18 replays/,
	);
	expect(versionSeen(shop, "original")?.itself?.[0]?.spread).toBeDefined();
	expect(seen(shop).comparisons[0]?.verdicts[0]?.spread).toBeDefined();
});

test("rule 6: replays are a number in all, the original's kept; --against compares on the replays both have", async () => {
	const shop = await started();
	const v1 = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(v1, { cases: "r1" }));
	expect(shop.sent).toHaveLength(6);
	const more = await shop.judged(
		shop.tryIt("v1", { cases: "r1", replays: "10" }),
	);
	expect(shop.sent).toHaveLength(20);
	expect(more.text).toContain(
		"says when (judge): worse 0 · same 0 · better 10 · 10 replays",
	);
	const v2 = shop.worktree("b", "Monday, thank you", "a");
	const beside = await shop.judged(
		shop.tryIt(v2, { cases: "r1", replays: "4", against: "v1" }),
	);
	expect(shop.sent).toHaveLength(24);
	expect(linesOf(beside)[0]).toEndWith("4 replays, against v1");
	expect(beside.text).toContain(
		"says when (judge): worse 0 · same 0 · better 4 · 4 replays",
	);
	expect(versionSeen(shop, "v2")?.against).toBe("v1");
	// what it is judged against is the first step: those of v1 it is compared with, not the ten there are nor the original's
	expect(versionSeen(shop, "v2")?.stage?.times?.[0]).toMatchObject({
		at: 1,
		name: "v1 replays",
		done: 4,
		of: 4,
	});
	expect(show(shop, "exp:1").text).toMatch(/v2 · .* · against v1/);
});

test("rule 7: with no question replays run and nothing is judged; the first ones written are judged on them, and change nothing", async () => {
	const shop = await started(NO_QUESTION);
	const worktree = shop.worktree("a", SOONER);
	const alone = await shop.tryIt(worktree, { cases: "6" });
	expect(alone.exit).toBe(0);
	expect(linesOf(alone)[0]).toBe(
		"exp:1 · v1 · on 6 cases, 3 replays, nothing judged: no rubric yet",
	);
	expect(alone.next).toEqual(["gbench show v1 --diff"]);
	expect(shop.records.comparisons.of(1)).toEqual([]);
	expect(show(shop, "v1").text).toContain("no rubric yet");
	const unconfirmed = await shop.confirm("v1", "2");
	expect(unconfirmed.text).toContain("no rubric yet to confirm v1 by");
	const sent = shop.sent.length;

	shop.write(FILE);
	const judged = await shop.judged(shop.tryIt("v1"));
	expect(shop.sent).toHaveLength(sent);
	expect(judged.text).toMatch(
		/better +says when \(judge\): worse 0 · same 0 · better 18 · 18 replays/,
	);
	expect(shop.records.experiments.get(1)?.setup.rubrics).toHaveLength(1);
	expect(versionSeen(shop, "v1")?.earlierQuestions).toBeUndefined();

	// asked once, a question left unwritten is a fault: the experiment goes on by those it has
	shop.context.notes = [];
	shop.write(NO_QUESTION);
	await shop.judged(shop.tryIt("v1"));
	expect(shop.records.experiments.get(1)?.setup.rubric.criteria).toHaveLength(
		3,
	);
});

test("rule 7: a changed question is asked of the version tried; the others keep theirs, marked, never the best", async () => {
	const shop = await started();
	await shop.judged(shop.tryIt(shop.worktree("a", SOONER)));
	expect(seen(shop).best?.version).toBe("v1");
	shop.write(FILE.replace("tells the customer sooner", "says sooner"));
	const next = await shop.judged(shop.tryIt(shop.worktree("b", LATER)));
	expect(next.text).toMatch(/worse +says when/);
	expect(versionSeen(shop, "v1")?.earlierQuestions).toBe(true);
	expect(versionSeen(shop, "v2")?.earlierQuestions).toBeUndefined();
	expect(seen(shop).best).toBeUndefined();
	expect(linesOf(show(shop, "v1"))[0]).toEndWith("· earlier rubric");
	expect(show(shop, "exp:1").text).toMatch(/v1 · .* · earlier rubric/);
	await shop.judged(shop.tryIt("v1"));
	expect(seen(shop).best?.version).toBe("v1");
});

test("rule 8: the original alone: its answers with no question; against itself once one is asked, and how often a yes or no question holds", async () => {
	const shop = await started(NO_QUESTION);
	const alone = await shop.tryIt("original", { cases: "2" });
	expect(alone.text).toBe(
		[
			"exp:1 · original · on 2 cases, 3 replays, nothing judged: no rubric yet",
			'  r1  "question of r1"',
			'  r2  "question of r2"',
		].join("\n"),
	);
	expect(alone.next).toEqual(["gbench show original/r1"]);
	expect(shop.sent).toHaveLength(6);
	const one = show(shop, "original/r1");
	expect(one.exit).toBe(0);
	expect(one.text).toStartWith("original/r1 · replay 1 of 3");
	expect(one.text).toContain("it comes Monday");
	expect(
		await (await versionReplaysResponse(shop.records, "1", "original")).json(),
	).toMatchObject({
		a: "original",
		b: "original",
		conversations: 2,
		// in the list's order
		pairs: [1, 3, 4, 6].map((at) => ({ id: `p${at}`, readings: [] })),
	});
	const pair = (await (
		await replayPairResponse(shop.records, "1", "original", "p1")
	).json()) as { a?: unknown; b?: unknown };
	expect([pair.a, pair.b].every(Boolean)).toBe(true);

	shop.write(
		FILE.replace(
			"    kind:",
			"    facts: { yes or no: Does it promise only what it can keep? }\n    kind:",
		),
	);
	const five = await shop.judged(shop.tryIt("original", { cases: "5" }));
	expect(linesOf(five)[0]).toBe(
		"exp:1 · original · on 5 cases, 3 replays, against itself",
	);
	expect(five.text).toMatch(/facts \(judge\): .*yes in 15 of 15 judged/);
	expect(linesOf(five)[1]).toMatch(
		/^ {2}says when \(judge\): the original against itself −\d+ to \+\d+$/,
	);
	const twelve = await shop.judged(shop.tryIt("original", { cases: "12" }));
	expect(linesOf(twelve)[0]).toBe(
		"exp:1 · original · on 12 cases, 3 replays, against itself",
	);
	expect(twelve.text).toMatch(
		/\n {2}says when \(judge\): the original against itself −\d+ to \+\d+\n/,
	);
	expect(twelve.text).toMatch(/facts \(judge\): .* · yes in 36 of 36 judged/);
	const stage = versionSeen(shop, "original")?.stage;
	expect(stage).toMatchObject({ at: 3, words: "original judged" });
	expect(stage?.times?.map(({ at }) => at)).toEqual([1, 3]);
	expect(show(shop, "original").text).toContain("yes in 36 of 36 judged");
	expect(shop.sent).toHaveLength(36);
	const refused = await shop.tryIt("original", { against: "v1" });
	expect(refused.text).toContain("original is judged against itself alone");
});

test("results prevent nothing: a version clearly worse is measured against, worked on and confirmed", async () => {
	const shop = await started();
	const first = await shop.judged(shop.tryIt(shop.worktree("a", LATER)));
	expect(first.text).toMatch(/worse +says when/);
	const onIt = await shop.judged(
		shop.tryIt(shop.worktree("b", SOONER, "a"), { against: "v1" }),
	);
	expect(onIt.exit).toBe(0);
	expect(onIt.text).toMatch(
		/better +says when \(judge\): worse 0 · same 0 · better 18 · 18 replays/,
	);
	const confirmed = await shop.judged(shop.confirm("v1", "6"));
	expect(confirmed.exit).toBe(0);
	expect(confirmed.text).toContain(
		"not confirmed on 6 cases no version had run on",
	);
	expect(shop.sent.filter((id) => id.split("/")[2] === "v1").length).toBe(
		2 * 6 * 3,
	);
});
