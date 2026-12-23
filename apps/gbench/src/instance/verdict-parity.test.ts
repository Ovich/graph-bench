// Verdict parity: each question's result (too few, every output the same, held back, split judgments, labels, the
// original's spread) said alike by show and the page.
import { afterEach, expect, test } from "bun:test";
import {
	type ComparisonDetail,
	disagreedCountOf,
	disagreedCountWords,
	disagreedWordsOf,
	identicalOutputsWordsOf,
	type OverviewVerdict,
	type PairReadingSummary,
	tooFewWordsOf,
	verdictWordsOf,
} from "@graph-bench/contracts";
import { pageExperimentAt, parity, stopAll } from "./status-parity.fixture";

afterEach(stopAll);

test("SH3-10 parity: a comparison before judging, each question's result on the page in the words show says it under", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { Compare } = await import("../compare");
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const line = shop.tryIt(shop.worktree("a", "Monday it comes, thank you"));
	let state: ReturnType<typeof Compare.stateOf>;
	for (let i = 0; i < 300 && !state; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (!running) continue;
		const comparison = shop.records.comparisons.of(running.n).at(-1);
		if (
			comparison?.setup.b === "v1" &&
			Compare.filesToJudge(shop.records, running.n).length
		)
			state = Compare.stateOf(shop.records, comparison.n);
	}
	if (!state) throw new Error("no comparison waiting for its judges");
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	}).text.split("\n");
	const { noResultWordsOf, resultOf } = (await import(
		pageExperimentAt("verdict-figures.ts")
	)) as {
		noResultWordsOf: (verdict: object) => string;
		resultOf: (verdict: object) => { word: string };
	};
	/** The label show says a question under (`to judge`, `no loss seen`), and its text after the name. */
	const cliOf = (reading: string) => {
		const at = shown.findIndex(
			(each) =>
				each.includes(` ${reading}: `) ||
				(each.startsWith("  to judge ") &&
					each.trim().split(/ {2,}/)[1]?.split(", ").includes(reading)),
		);
		const label = shown
			.slice(0, at + 1)
			.map((each) => /^ {2}(\S.*?) {2,}/.exec(each)?.[1])
			.findLast(Boolean);
		return { label, text: shown[at]?.split(`${reading}: `)[1] };
	};
	const unjudged = state.verdicts.filter(
		(each) => each.standing === "not judged yet",
	);
	expect(unjudged.length).toBeGreaterThan(0);
	for (const verdict of state.verdicts) {
		const cli = cliOf(verdict.reading);
		const page =
			verdict.standing === "not judged yet"
				? noResultWordsOf(verdict)
				: resultOf(verdict).word;
		// V6-1: one not judged yet is named under show's `to judge`, the page's words the same
		expect({ reading: verdict.reading, page }).toEqual({
			reading: verdict.reading,
			page: cli.label as string,
		});
	}
	await shop.judged(line);
}, 60_000);

test("V5-4 parity: a result on too few cases, said by show and on the page (/api/experiments) in the same words: can't tell and why", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith({ conversations: 5 });
	await shop.judged(shop.start());
	// --full: past the stop before wave 0 that 5 conversations meet, so there is a result to read
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you"), {
			full: true,
		}),
	);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	}).text.split("\n");
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: {
			comparisons: { b: string; set?: string; verdicts: OverviewVerdict[] }[];
		}[];
	};
	const verdicts =
		// newest first: the round's whole read, not a wave's on the way
		page.experiments[0]?.comparisons.find(
			(each) => each.b === "v1" && !each.set,
		)?.verdicts ?? [];
	const { resultOf } = (await import(
		pageExperimentAt("verdict-figures.ts")
	)) as {
		resultOf: (verdict: OverviewVerdict) => { word: string };
	};
	const few = verdicts.filter((each) => each.standing === "too few cases");
	expect(few.length).toBeGreaterThan(0);
	/** The label show says a question under (`can't tell`), and its text after the name. */
	const cliOf = (reading: string) => {
		const at = shown.findIndex(
			(each) =>
				each.includes(` ${reading}: `) ||
				(each.startsWith("  to judge ") &&
					each.trim().split(/ {2,}/)[1]?.split(", ").includes(reading)),
		);
		const label = shown
			.slice(0, at + 1)
			.map((each) => /^ {2}(\S.*?) {2,}/.exec(each)?.[1])
			.findLast(Boolean);
		return { label, text: shown[at]?.split(`${reading}: `)[1] };
	};
	for (const verdict of few) {
		expect({
			reading: verdict.reading,
			label: resultOf(verdict).word as string | undefined,
			text: tooFewWordsOf(verdict),
		}).toEqual({ reading: verdict.reading, ...cliOf(verdict.reading) });
		expect(tooFewWordsOf(verdict)).toEndWith("; a result needs 6");
	}
}, 60_000);

test("item-4 parity: a verdict on conversations held back counts conversations on the page's line as show counts them, in the unit its comparison's state gives", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { aimWordsOf } = (await import(
		pageExperimentAt("verdict-line.tsx")
	)) as { aimWordsOf: (verdict: OverviewVerdict) => string | undefined };
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", "Monday it comes, thank you");
	await shop.judged(shop.tryIt(worktree));
	const finished = await shop.judged(shop.finish(worktree));
	// m11: show counts those held back in conversations
	expect(finished.text).toContain(
		"says when: better · 8 of 8 conversations up",
	);
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: {
			comparisons: { b: string; set?: string; verdicts: OverviewVerdict[] }[];
		}[];
	};
	const comparisons = page.experiments[0]?.comparisons ?? [];
	const heldBack = comparisons
		.find((each) => each.b === "v1" && each.set === "test")
		?.verdicts.find((each) => each.reading === "says when");
	const workedOn = comparisons
		.find((each) => each.b === "v1" && !each.set)
		?.verdicts.find((each) => each.reading === "says when");
	expect(heldBack?.unit).toBe("conversation");
	expect(workedOn?.unit).toBe("case");
	// before: the page said `8 of 8 cases better` wherever n and the cases were as many
	expect(aimWordsOf(heldBack as OverviewVerdict)).toStartWith(
		"8 of 8 conversations better on says-when, sure",
	);
}, 60_000);

test("item-4 parity: every output the same, said in show's words on the page's line, brief or whole", async () => {
	const { aimWordsOf } = (await import(
		pageExperimentAt("verdict-line.tsx")
	)) as {
		aimWordsOf: (verdict: OverviewVerdict, isBrief?: boolean) => string;
	};
	const tied = {
		reading: "kind",
		grader: "pairwise",
		standing: "tied",
		n: 6,
		cases: 6,
		unit: "case",
		moved: { up: 0, down: 0 },
		identicalCases: { count: 6, of: 6 },
	} as const;
	const cli = verdictWordsOf(tied, { counted: () => "" });
	expect(cli).toBe(identicalOutputsWordsOf({ count: 6, of: 6 }));
	expect(aimWordsOf(tied)).toBe(`same on kind: ${cli}`);
	// before: `same on kind: the outputs were identical`
	expect(aimWordsOf(tied, true)).toBe(
		"same on kind: the same output on every case",
	);
	expect(
		verdictWordsOf(
			{ ...tied, identicalCases: undefined },
			{ counted: () => "" },
		),
	).toBe("the same output on every case");
});

test("C3-2-13 parity: a version that gave the original's outputs: show and the page's verdict (/api/experiments) carry the same count, said in the one sentence", async () => {
	const { shopWith, MODEL } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const shop = shopWith();
	await shop.judged(shop.start());
	// reply.txt changed, the words said not: the version's outputs are the original's
	// --full: read on every case, not stopped once better is out of reach
	await shop.judged(
		shop.tryIt(shop.worktree("a", `thank you, it comes Monday by ${MODEL}`), {
			full: true,
		}),
	);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	}).text;
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: {
			comparisons: { b: string; set?: string; verdicts: OverviewVerdict[] }[];
		}[];
	};
	const verdicts =
		// newest first: the round's whole read, not a wave's on the way
		page.experiments[0]?.comparisons.find(
			(each) => each.b === "v1" && !each.set,
		)?.verdicts ?? [];
	const same = verdicts.filter((each) => each.identicalCases);
	expect(same.map((each) => each.reading)).toEqual(["says when", "kind"]);
	for (const verdict of same) {
		expect(verdict.identicalCases).toEqual({ count: 6, of: 6 });
		expect(shown).toContain(
			`${verdict.reading}: ${identicalOutputsWordsOf(verdict.identicalCases as { count: number; of: number })}`,
		);
	}
}, 60_000);

test("T146 parity: where a pair's two judgments disagreed, show v1 counts it per question as the page's pairs (/api/comparisons) do, and show <case> names the two picks as the page's split cell does", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { comparisonDetailResponse } = await import("./comparison-route");
	// judges that pick the output shown first where they see nothing between the two: `kind` ties, so its two judgments disagree
	const shop = shopWith({ conversations: 12, firstOnTie: true });
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const show = (address: string) =>
		showExperiment(shop.context, {
			verb: "show",
			args: [address],
			flags: {},
			folder: shop.folder,
		}).text.split("\n");
	const comparison = shop.records.comparisons
		.of(1)
		.findLast((each) => each.setup.b === "v1");
	const detail = (await comparisonDetailResponse(
		shop.records,
		String(comparison?.n),
	).json()) as ComparisonDetail;
	const kind = disagreedCountOf(detail.pairs, "kind");
	expect(kind.disagreed).toBeGreaterThan(0);
	const versionLine = show("v1").find((each) => each.includes(" kind: "));
	parity(
		[versionLine ?? ""],
		"kind's disagreed count",
		disagreedCountWords(kind) ?? "",
	);
	// a question whose judgments never disagreed says nothing of it, on either side
	expect(disagreedCountWords(disagreedCountOf(detail.pairs, "says when"))).toBe(
		undefined,
	);
	expect(show("v1").join("\n")).not.toMatch(/says when: [^\n]*disagreed/);
	const split = detail.pairs.find((row) =>
		row.readings.some((each) => each.reading === "kind" && each.ordersDisagree),
	);
	const reading = split?.readings.find((each) => each.reading === "kind");
	if (!split || !reading) throw new Error("no pair whose judgments disagreed");
	const { pairAnswerOf } = (await import(
		pageExperimentAt("pair-answer.ts")
	)) as {
		pairAnswerOf: (
			reading: PairReadingSummary,
			a: string,
			b: string,
		) => { title: string };
	};
	const disagreed = disagreedWordsOf(reading, detail.a, detail.b);
	expect(disagreed).toBeDefined();
	expect(pairAnswerOf(reading, detail.a, detail.b).title).toContain(
		`${disagreed}`,
	);
	// V6-3: the two picks said once, in the one order, never also as a list that reads like a ranking
	expect(
		show(`v1/${split.case}`).find((each) => each.includes(" kind: ")),
	).toMatch(new RegExp(`^ {2}kind: ${disagreed}( · |$)`));
}, 60_000);

test("P5 parity (sequential-testing #D17): a case's business-case label, said alike by show <version>/<case>, its --json and the page's case head (/api/comparisons)", async () => {
	const { shopWith } = await import("../experiment/shop.fixture");
	const { showExperiment } = await import("../experiment/show-verb");
	const { comparisonDetailResponse } = await import("./comparison-route");
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const comparison = shop.records.comparisons
		.of(1)
		.findLast((each) => each.setup.b === "v1");
	const detail = (await comparisonDetailResponse(
		shop.records,
		String(comparison?.n),
	).json()) as ComparisonDetail;
	const [first] = detail.cases;
	if (!first?.label) throw new Error("no labelled case on the page");
	// no tags program and no balance key: the fallback, its turn and what it was asked
	expect(first.label).toMatch(/^turn \d+ · "/);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: [`v1/${first.case}`],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.text.split("\n")[0]).toContain(
		`v1/${first.case} · ${first.label} · replay`,
	);
	expect((shown.data as { label?: string }).label).toBe(first.label);
	const head = detail.conversationHeads?.find((each) =>
		each.cases.includes(first.case),
	);
	expect(head?.label).toBeDefined();
}, 60_000);

test("W-8, W-9 parity: a result inside the original's own spread, said by show and the version's line on the page in one set of words", async () => {
	const { Compare } = await import("../compare");
	const { aimWordsOf } = (await import(
		pageExperimentAt("verdict-line.tsx")
	)) as { aimWordsOf: (verdict: OverviewVerdict) => string | undefined };
	const inside = {
		reading: "holds-more-value",
		grader: "pairwise",
		standing: "no clear difference",
		n: 7,
		moved: { up: 4, down: 3 },
		winRate: { value: 0.58, low: 0.45, high: 0.75 },
		spread: { low: 0.51, high: 0.875 },
		withinSpread: true,
	} as const;
	const cli = Compare.spreadText(inside as never);
	expect(cli).toBe(
		"can't tell: +16 is inside the +2 to +75 the original scores against itself",
	);
	expect(aimWordsOf(inside as unknown as OverviewVerdict)).toBe(
		`4 of 7 cases better on holds-more-value, ${cli}`,
	);
});
