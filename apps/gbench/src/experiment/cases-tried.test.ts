// Every case of the experiment is told of every version, tried or not (runs-cases-waves#D28).

import { Database } from "bun:sqlite";
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import type { CaseStand, ComparisonDetail } from "@graph-bench/contracts";
import {
	comparisonDetailResponse,
	versionReplaysResponse,
} from "../instance/comparison-route";
import { caseVerb } from "./case-verb";
import { partlyJudged } from "./cases-tried";
import { Overview } from "./overview";
import { FILE, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { Work } from "./work";

setDefaultTimeout(60_000);

const open: Shop[] = [];
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

/** The original judged on seven of its cases, v1 on one of them picked by name. */
const onOneOfSeven = async () => {
	const shop = shopWith({ conversations: 7 });
	open.push(shop);
	await shop.start();
	await shop.judged(shop.tryIt("original", { cases: "7" }));
	const made = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(made, { cases: "r3" }));
	return shop;
};
const detailOf = async (shop: Shop, version: string) => {
	const its = Overview.experimentsOf(shop.records)[0]?.versions.find(
		({ name }) => name === version,
	);
	const answer = its?.result
		? comparisonDetailResponse(shop.records, `${its.result}`)
		: versionReplaysResponse(shop.records, "1", version);
	return (await answer.json()) as ComparisonDetail;
};
const untriedIn = async (shop: Shop, version: string) =>
	(await detailOf(shop, version)).untried?.map((each) => [
		each.case,
		each.original,
	]);
const shown = (shop: Shop, version: string) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [version],
		flags: {},
		folder: shop.folder,
	});

test("a version on one of seven: the six others, in the list's order, the original judged on them; its count and what is read of it stay on its own", async () => {
	const shop = await onOneOfSeven();
	expect(await untriedIn(shop, "v1")).toEqual(
		["r1", "r2", "r4", "r5", "r6", "r7"].map((name) => [name, "judged"]),
	);
	const { cases, conversations } = await detailOf(shop, "v1");
	expect([cases.map((each) => each.case), conversations]).toEqual([["r3"], 1]);
	expect(await untriedIn(shop, "original")).toBeUndefined();
});

test("show says the same count, and its first line tries the rest, as printed", async () => {
	const shop = await onOneOfSeven();
	const said = shown(shop, "v1");
	expect(said.text).toContain(
		"\n  partial: 1 of 7 cases, picked. 6 more ready: the original is judged on them\n",
	);
	expect(said.next[0]).toBe("gbench try v1 --cases all");
	await shop.judged(shop.tryIt("v1", { cases: "all" }));
	expect(await untriedIn(shop, "v1")).toBeUndefined();
	const after = shown(shop, "v1");
	expect(after.text).not.toContain("partial");
	expect(after.next.join("\n")).not.toContain("--cases");
});

test("one listed since, with its run: not tried yet, by the original as well", async () => {
	const shop = await onOneOfSeven();
	shop.record(1);
	await shop.start();
	expect((await untriedIn(shop, "v1"))?.at(-1)).toEqual(["r8", undefined]);
	// the original lists it with its own, no replay asked (D18)
	const { cases, untried } = await detailOf(shop, "original");
	expect(untried).toBeUndefined();
	expect(
		cases.filter(({ pairs }) => pairs === 0).map((each) => each.case),
	).toEqual(["r8"]);
	expect(shown(shop, "v1").text).toContain(
		"6 more ready: the original is judged on them; 1 it has not run on",
	);
});

/** An original judged on seven, a version whose reply is this one, and its line's answer. */
const triedWith = async (reply: string, cases: string) => {
	const shop = shopWith({ conversations: 7 });
	open.push(shop);
	await shop.start();
	await shop.judged(shop.tryIt("original", { cases: "7" }));
	const made = shop.worktree("a", reply);
	return { shop, said: await shop.judged(shop.tryIt(made, { cases })) };
};
const REST = "gbench try v1 --cases all";

test("a case added to a judged version: case says its one next line replays the original on it too, and it does", async () => {
	const { shop } = await triedWith("Monday it comes, thank you", "7");
	shop.record(1);
	const listed = await caseVerb(shop.context, {
		verb: "case",
		args: [],
		flags: {},
		folder: shop.folder,
	});
	expect(listed.text.split("\n").at(-1)).toBe(
		"that line replays v1 and the original on the cases each lacks: the original needs no line of its own",
	);
	expect(listed.next).toEqual([REST]);
	const before = shop.sent.length;
	const stage: (string | undefined)[] = [];
	shop.ways.onReplay = () => stage.push(Overview.stageNow(shop.records)?.words);
	await shop.judged(shop.tryIt("v1", { cases: "all" }));
	// the wave's own replays are what is waited for, those there before said apart
	expect(stage.find((words) => words?.startsWith("replaying v1"))).toStartWith(
		"replaying v1 · 0 of 3 new replays (21 kept)",
	);
	const sent = shop.sent.slice(before);
	expect(sent.every((id) => id.includes("/r8/"))).toBe(true);
	expect(sent.some((id) => id.includes("/original/"))).toBe(true);
	expect(sent.some((id) => id.includes("/v1/"))).toBe(true);
});

test("case's line for a version judged against another keeps the --against, and says what it leaves to the other", async () => {
	const { shop } = await triedWith("Monday it comes, thank you", "7");
	await shop.judged(
		shop.tryIt(shop.worktree("b", "Monday, thank you"), {
			cases: "7",
			against: "v1",
		}),
	);
	shop.record(1);
	const listed = await caseVerb(shop.context, {
		verb: "case",
		args: [],
		flags: {},
		folder: shop.folder,
	});
	expect(listed.next).toEqual(["gbench try v2 --cases all --against v1"]);
	expect(listed.text.split("\n").at(-1)).toBe(
		"that line replays v2 alone, judged against v1 on the cases both have: gbench try v1 --cases all brings v1 the new ones",
	);
});

test("try ends on what its judging lacks, the line for the rest first; so does the line that picks it up again", async () => {
	const { shop, said } = await triedWith("Monday it comes, thank you", "r3,r5");
	const partial =
		"  partial: 2 of 7 cases, both picked. 5 more ready: the original is judged on them";
	expect(said.text.split("\n").at(-1)).toBe(partial);
	expect(said.next[0]).toBe("gbench try v1 --cases all");
	const again = await shop.judged(shop.tryIt("v1"));
	expect(again.text.split("\n").at(-1)).toBe(partial);
	expect(again.next[0]).toBe("gbench try v1 --cases all");
	expect(shown(shop, "v1").text.split("\n")[1]).toBe(partial);
	// where its result stands, in few words
	expect(shown(shop, "exp:1").text).toMatch(
		/\n {2}v1 · .* · partial · 2 of 7 cases, both picked\n/,
	);
	expect(Overview.briefLines(shop.records).at(-1)).toBe(
		"  v1 · partial · 2 of 7 cases, both picked",
	);
});

test("one a count drew is not picked; a loss to look into comes after the rest", async () => {
	const { shop, said } = await triedWith("we will see, sorry", "1");
	expect(said.text.split("\n").at(-1)).toBe(
		"  partial: 1 of 7 cases. 6 more ready: the original is judged on them",
	);
	expect(said.next.slice(0, 2)).toEqual([REST, "gbench show v1/r1"]);
	expect(shown(shop, "v1").next).toEqual([REST, "gbench show v1/r1"]);
});

test("from six cases on: a clear gain goes to the rest first, none to the next version, then the rest; a loss to look into before both", async () => {
	const rest = "gbench try v1 --cases all";
	const gained = await triedWith("Monday it comes, thank you", "6");
	const count =
		"  partial: 6 of 7 cases. 1 more ready: the original is judged on it";
	expect(gained.said.text.split("\n").at(-1)).toBe(count);
	expect(gained.said.next[0]).toBe(rest);

	const same = await triedWith("thank you: it comes Monday", "6");
	expect(same.said.text.split("\n").at(-1)).toBe(count);
	expect(same.said.text).toContain("\n  the next version: change ");
	expect(same.said.next).toEqual([
		expect.stringMatching(/^gbench try \S*a$/),
		rest,
	]);

	const lost = await triedWith("we will see, sorry", "6");
	const { next } = shown(lost.shop, "v1");
	expect(next).toEqual([
		"gbench show v1/r1",
		expect.stringMatching(/^gbench try \S*a$/),
		rest,
	]);
	expect(lost.said.next).toEqual(next);
});

test("a replay's calls say whose they are, with the line that shows the other side's (F43)", async () => {
	const shop = await onOneOfSeven();
	const lines = shown(shop, "v1/r3/2").text.split("\n");
	const at = lines.indexOf("  calls of v1");
	expect(lines[at + 1]).toBe(
		"    those of original: gbench show original/r3/2",
	);
	expect(lines[at + 2]).toStartWith("  call 1 ");
	const its = shown(shop, "original/r3/2").text;
	expect(its).toStartWith("original/r3 · replay 2 of 3 · ");
	expect(its).toContain("\n  calls of original\n  call 1 ");
});

test("tried on every case, nothing is said of it", async () => {
	const { shop, said } = await triedWith("Monday it comes, thank you", "all");
	const brief = Overview.briefLines(shop.records).join("\n");
	for (const text of [said.text, shown(shop, "exp:1").text, brief])
		expect(text).not.toContain("partial");
	expect(said.next.join("\n")).not.toContain("--cases");
});

test("one left for a newer version: its cases not tried are told, the line for them after the next version's", async () => {
	const shop = await onOneOfSeven();
	const other = shop.worktree("b", "It comes on Monday, thanks");
	await shop.judged(shop.tryIt(other, { cases: "7" }));
	const said = shown(shop, "v1");
	expect(said.text).toContain("partial: 1 of 7 cases, picked.");
	expect(said.next[0]).not.toContain("--cases");
	expect(said.next.at(-1)).toBe("gbench try v1 --cases all");
});

test("an experiment that ended: still told, with no line to try them", async () => {
	const shop = await onOneOfSeven();
	await shop.finish();
	expect(await untriedIn(shop, "v1")).toHaveLength(6);
	const said = shown(shop, "exp:1/v1");
	expect(said.text).toContain(
		"\n  partial: 1 of 7 cases, picked. 6 more ready: the original is judged on them\n",
	);
	expect(said.next.join("\n")).not.toContain("--cases");
});

/** What is said of a result on some of the cases, with nothing said once it is on all. */
const partlyOf = (shop: Shop, version: string) => {
	const experiment = shop.records.experiments.get(1);
	return (
		experiment &&
		partlyJudged(
			shop.records,
			experiment,
			version === "original"
				? (experiment.setup.versions[0] ?? version)
				: version,
		)
	);
};

test("judged in part: how many of all, those not tried and those only to judge apart; nothing once all are, until one more has its run", async () => {
	const shop = await onOneOfSeven();
	expect(partlyOf(shop, "v1")).toEqual({
		judged: 1,
		of: 7,
		untried: 6,
		unjudged: 0,
	});
	expect(partlyOf(shop, "original")).toBeUndefined();
	const judges = shop.ways.wait;
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 200 };
	await shop.tryIt("v1", { cases: "all" });
	expect(partlyOf(shop, "v1")).toEqual({
		judged: 1,
		of: 7,
		untried: 0,
		unjudged: 6,
	});
	expect(shown(shop, "v1").text).toContain(
		"\n  partial: 1 of 7 cases, 1 of them picked. 6 replayed, not judged\n",
	);
	const v1 = Overview.of(shop.records).experiments[0]?.versions.at(-1);
	expect([...(v1?.stands ?? [])].sort()).toEqual([
		"judged",
		...Array(6).fill("replayed"),
	]);
	shop.ways.wait = judges;
	await shop.judged(shop.tryIt("v1", { cases: "all" }));
	expect(partlyOf(shop, "v1")).toBeUndefined();
	shop.record(1);
	await shop.start();
	expect([partlyOf(shop, "v1"), partlyOf(shop, "original")]).toEqual([
		{ judged: 7, of: 8, untried: 1, unjudged: 0 },
		{ judged: 7, of: 8, untried: 1, unjudged: 0 },
	]);
});

test("where each version stands on every case, by the case's place whatever the version, and what a case of it took (#D37)", async () => {
	const shop = await onOneOfSeven();
	shop.record(1);
	await shop.start();
	const [its] = Overview.of(shop.records).experiments;
	const places = its?.everyCase?.map((each) => each.case) ?? [];
	expect(places).toHaveLength(8);
	expect(its?.everyCase?.[0]?.opens).toStartWith("question of r");
	const at = (name: string) => its?.versions.find((each) => each.name === name);
	expect(at("v1")?.stands).toEqual(
		places.map((name) => (name === "r3" ? "judged" : "not tried")),
	);
	expect(at("original")?.stands).toEqual(
		places.map((name) => (name === "r8" ? "not tried" : "judged")),
	);
	expect(at("v1")?.perCase?.ms).toBeGreaterThan(0);
});

test("judged on an earlier rubric is judged, never not judged nor not tried (#D37)", async () => {
	const shop = shopWith({ conversations: 7 });
	open.push(shop);
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday"), { cases: "2" }));
	shop.write(FILE.replace("kind:", "facts:"));
	await shop.judged(shop.tryIt("original", { cases: "7" }));
	const v1 = Overview.of(shop.records).experiments[0]?.versions.at(-1);
	expect([...(v1?.stands ?? [])].sort()).toEqual([
		"judged",
		"judged",
		...Array(5).fill("not tried"),
	]);
});

/** What the boxes say of each comparison of the experiment, and of each version, beside the cases its list has. */
const lookOf = async (shop: Shop) => {
	const [its] = Overview.of(shop.records).experiments;
	const names = its?.everyCase.map((each) => each.case) ?? [];
	const by = (stands: readonly CaseStand[] = []) =>
		Object.fromEntries(names.map((name, at) => [name, stands[at]]));
	const seenIn = async (
		of: string,
		answer: Response,
		stands: readonly CaseStand[] | undefined,
	) => {
		const { cases, untried = [] } = (await answer.json()) as ComparisonDetail;
		return {
			of,
			listed: cases.map((each) => each.case).sort(),
			untried: untried.map((each) => each.case).sort(),
			stands: by(stands),
		};
	};
	const comparisons = await Promise.all([
		...(its?.comparisons ?? []).map(({ n, a, b, isConfirming, stands }) =>
			seenIn(
				`${b} against ${a}${isConfirming ? " confirming" : ""}`,
				comparisonDetailResponse(shop.records, `${n}`),
				stands,
			),
		),
		// its final check replayed, before its judges are asked
		...(its?.versions ?? []).flatMap(({ name, confirming }) =>
			confirming
				? [
						seenIn(
							`${name} to be confirmed`,
							versionReplaysResponse(shop.records, "1", name, true),
							confirming.stands,
						),
					]
				: [],
		),
	]);
	return {
		comparisons,
		of: (version: string) =>
			by(its?.versions.find(({ name }) => name === version)?.stands),
	};
};
const isInList = (stand: CaseStand | undefined) =>
	stand !== "not tried" && stand !== "in another comparison";
const filledIn = (stands: Record<string, CaseStand | undefined>) =>
	Object.keys(stands)
		.filter((name) => isInList(stands[name]))
		.sort();

test("each against has its own cases: a box is filled only where the list under it has the case, at every moment of a try, of one against another version, and of a confirmation", async () => {
	const shop = shopWith({ conversations: 12 });
	open.push(shop);
	await shop.start();
	const seen = new Map<string, Set<CaseStand>>();
	const before = new Set<string>();
	const own = new Set<string>();
	const onReplays: ReturnType<typeof lookOf>[] = [];
	let isDone = false;
	const check = (look: Awaited<ReturnType<typeof lookOf>>) => {
		for (const { of, listed, untried, stands } of look.comparisons) {
			expect([of, filledIn(stands)]).toEqual([of, listed]);
			// a box for each case of the list, tried or not, and no other
			const open = Object.keys(stands).filter(
				(name) => stands[name] === "not tried",
			);
			expect([of, open.sort()]).toEqual([of, untried]);
			const all = seen.get(of) ?? new Set();
			for (const name of listed) if (stands[name]) all.add(stands[name]);
			seen.set(of, all);
		}
	};
	const watch = async () => {
		while (!isDone) {
			check(await lookOf(shop));
			await Bun.sleep(1);
		}
	};
	// until its judges are asked, the replays that confirm it show on the version, as they come in
	shop.ways.onReplay = () => {
		if (!Work.isConfirming(shop.records)) return;
		const [its] = Overview.of(shop.records).experiments;
		const v2 = its?.versions.find(({ name }) => name === "v2");
		if (v2?.confirmation !== undefined) return;
		onReplays.push(lookOf(shop));
		for (const [at, { case: name }] of (its?.everyCase ?? []).entries()) {
			before.add(`${name} ${v2?.confirming?.stands?.[at]}`);
			own.add(`${name} ${v2?.stands?.[at]}`);
		}
	};
	const watching = watch();
	const v1 = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(v1, { cases: "3" }));
	await shop.judged(shop.tryIt("v1", { cases: "5" }));
	const v2 = shop.worktree("b", "Monday it comes, thanks", "a");
	await shop.judged(shop.tryIt(v2, { cases: "2" }));
	await shop.judged(shop.tryIt("v2", { against: "v1", cases: "5" }));
	await shop.judged(shop.confirm(v2, "4"));
	isDone = true;
	await watching;
	for (const look of await Promise.all(onReplays)) check(look);

	const last = await lookOf(shop);
	const countIn = (of: string) => {
		const its = last.comparisons.find((each) => each.of === of);
		return Object.values(its?.stands ?? {}).reduce<Record<string, number>>(
			(all, each) => ({ ...all, [`${each}`]: (all[`${each}`] ?? 0) + 1 }),
			{},
		);
	};
	expect(countIn("v2 against original confirming")).toMatchObject({
		judged: 4,
		"in another comparison": 5,
		"not tried": 3,
	});
	expect(countIn("v2 against v1")).toMatchObject({
		judged: 5,
		"in another comparison": 4,
	});
	// the version's own are its result's, never those that confirm it added to them
	expect(
		Object.values(last.of("v2")).filter((each) => each === "judged"),
	).toHaveLength(5);
	// a case is not judged before its replays are in, one that confirms neither
	const [first] = Object.entries(
		last.comparisons.find(({ of }) => of.endsWith("confirming"))?.stands ?? {},
	).flatMap(([name, stand]) => (stand === "judged" ? [name] : []));
	expect(before).toContain(`${first} in this wave`);
	expect(before).not.toContain(`${first} judged`);
	// nor is it ever one of those the version is worked on
	expect([...own].filter((each) => each.startsWith(`${first} `))).toEqual([
		`${first} in another comparison`,
	]);
	expect(seen.get("v2 to be confirmed")).toContain("in this wave");
	// its judgments show as they come in
	expect(seen.get("v2 against original confirming")).toContain("replayed");
	expect(seen.get("v2 against original confirming")).toContain("judged");
});

test("a line that stopped with a replay of a case to come: that case is partly replayed, never told as replayed", async () => {
	const shop = shopWith();
	open.push(shop);
	await shop.start();
	const { wait } = shop.ways;
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 200 };
	await shop.tryIt(shop.worktree("a", "Monday it comes"), { cases: "2" });
	shop.ways.wait = wait;
	shop.reopened((file) => {
		const db = new Database(file);
		db.run(
			"DELETE FROM experiment_samples WHERE version = (SELECT name FROM versions WHERE original = 0) AND k = 3 AND case_name = (SELECT min(case_name) FROM experiment_samples WHERE version = (SELECT name FROM versions WHERE original = 0))",
		);
		db.close();
	});
	const v1 = Overview.of(shop.records).experiments[0]?.versions.at(-1);
	expect(
		(v1?.stands ?? []).filter((each) => each !== "not tried").sort(),
	).toEqual(["partly replayed", "replayed"]);
});

test("confirmed again on a rubric changed since: from its first replay the new final check is the one read, none of its cases judged yet; the earlier one stays beside it", async () => {
	const shop = shopWith({ conversations: 12 });
	open.push(shop);
	await shop.start();
	const v1 = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(v1, { cases: "3" }));
	await shop.judged(shop.confirm(v1, "4"));
	const first = Overview.of(shop.records).experiments[0]?.versions.at(-1);
	expect(first?.confirmation).toBeDefined();
	shop.write(FILE.replace("says when: Which", "facts: Which"));
	await shop.start();
	const looks: ReturnType<typeof lookOf>[] = [];
	const seen: string[] = [];
	shop.ways.onReplay = () => {
		if (!Work.isConfirming(shop.records)) return;
		const [its] = Overview.of(shop.records).experiments;
		const version = its?.versions.at(-1);
		if (version?.confirmation === undefined) looks.push(lookOf(shop));
		seen.push(
			version?.confirming && version.confirmation === undefined
				? "the new one"
				: "the earlier one",
		);
		expect(version?.confirming?.stands ?? ["judged"]).not.toContain("judged");
		expect(its?.comparisons.map(({ n }) => n)).toContain(
			first?.confirmation as number,
		);
	};
	await shop.judged(shop.confirm(v1, "6"));
	expect(new Set(seen)).toEqual(new Set(["the new one"]));
	for (const { comparisons } of await Promise.all(looks))
		for (const { of, listed, stands } of comparisons)
			if (of.endsWith("to be confirmed"))
				expect(filledIn(stands)).toEqual(listed);
	const last = Overview.of(shop.records).experiments[0]?.versions.at(-1);
	expect(last?.confirming).toBeUndefined();
	expect(last?.confirmation).toBeGreaterThan(first?.confirmation as number);
});

test("a case that confirmed a version, replayed more on it since: the final check lists the replays it was judged on, and no other", async () => {
	const shop = shopWith({ conversations: 12 });
	open.push(shop);
	await shop.start();
	const v1 = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(v1, { cases: "3" }));
	await shop.judged(shop.confirm(v1, "4"));
	const confirmation = () =>
		Overview.of(shop.records).experiments[0]?.comparisons.find(
			({ isConfirming }) => isConfirming,
		);
	const read = async () =>
		(await comparisonDetailResponse(
			shop.records,
			`${confirmation()?.n}`,
		).json()) as ComparisonDetail;
	const { pairs } = await read();
	const [first, other] = new Set(pairs.map((row) => row.case));
	await shop.judged(
		shop.tryIt("v1", { cases: `${first},${other}`, replays: "6" }),
	);
	const now = await read();
	expect(now.pairs.map(({ id }) => id)).toEqual(pairs.map(({ id }) => id));
	expect(now.pairs).toHaveLength(now.comparison?.pairs ?? 0);
	expect(
		confirmation()?.stands?.filter((each) => each === "judged"),
	).toHaveLength(4);
});
