// The cases list (node-replay T13): cases ordered by their paired difference, lowest first, and turned, as recorded while
// answers come in; each a grid of its own, its unstable mark; what can be shown of them, each with its count.
import { expect, test } from "bun:test";
import {
	type CaseSummary,
	caseDeltaWordsOf,
	type OverviewExperiment,
	type PairRow,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { casesInOrder, choicesOf, pairsKept } from "./case-filters";
import { CaseList, countFactsOf, useCaseChoice } from "./case-list";
import { pairAnswerOf } from "./pair-answer";

const summary = (
	name: string,
	delta: number | undefined,
	spread: number,
): CaseSummary => ({
	case: name,
	pairs: 1,
	deltas: delta === undefined ? [] : [{ reading: "tone", delta }],
	spread: { value: spread, reading: "tone" },
	unstable: spread >= 0.5,
});

const cases = [
	summary("c1", 0.5, 0),
	summary("c2", -1, 0.75),
	summary("c3", undefined, 0.25),
	summary("c4", 0, 0),
];

const row = (
	id: string,
	name: string,
	tone: { a: number; b: number },
	pick: { bShare: number; ordersDisagree?: true },
	check: { a: number; b: number },
): PairRow => ({
	id,
	case: name,
	readings: [
		{ reading: "tone", grader: "single", ...tone },
		{ reading: "pick", grader: "pairwise", ...pick },
		{
			reading: "length",
			grader: "programmatic",
			...check,
		},
	],
});

const pairs = [
	row("p1", "c1", { a: 3, b: 3 }, { bShare: 0.5 }, { a: 1, b: 1 }),
	row(
		"p2",
		"c2",
		{ a: 3, b: 4 },
		{ bShare: 0.5, ordersDisagree: true },
		{ a: 1, b: 1 },
	),
	row("p3", "c3", { a: 3, b: 3 }, { bShare: 1 }, { a: 1, b: 0 }),
	row("p4", "c4", { a: 3, b: 3 }, { bShare: 0.5 }, { a: 1, b: 1 }),
];

test("by name goes by number, and cases alike on a reading go as recorded, turned or not", () => {
	const inOrder = (order: Parameters<typeof casesInOrder>[1]) =>
		casesInOrder(
			[summary("r24", 0, 0), summary("r5", 0, 0), summary("r11", 0, 0)],
			order,
		).map((each) => each.case);
	const byName = { name: true } as const;
	expect(inOrder({ by: byName, lowestFirst: true })).toEqual([
		"r5",
		"r11",
		"r24",
	]);
	expect(inOrder({ by: byName, lowestFirst: false })).toEqual([
		"r24",
		"r11",
		"r5",
	]);
	for (const lowestFirst of [true, false])
		expect(inOrder({ by: { delta: "tone" }, lowestFirst })).toEqual([
			"r24",
			"r5",
			"r11",
		]);
});

test("by a criterion, cases go lowest paired difference first; turned, highest first; a case without one goes last either way", () => {
	const order = { by: { delta: "tone" }, lowestFirst: true };
	expect(casesInOrder(cases, order).map((each) => each.case)).toEqual([
		"c2",
		"c4",
		"c1",
		"c3",
	]);
	expect(
		casesInOrder(cases, { ...order, lowestFirst: false }).map(
			(each) => each.case,
		),
	).toEqual(["c1", "c4", "c2", "c3"]);
	expect(
		casesInOrder(cases, { by: { spread: true }, lowestFirst: false }).map(
			(each) => each.case,
		),
	).toEqual(["c2", "c3", "c1", "c4"]);
	expect([
		// in the unit of the criterion's own score: judges' picks and yes or no out of 100, grades on their scale
		caseDeltaWordsOf("pairwise", 1 / 6),
		caseDeltaWordsOf("pairwise", -1),
		caseDeltaWordsOf("yes or no", -1 / 3),
		caseDeltaWordsOf("pairwise", 0),
		caseDeltaWordsOf("single", 1 / 3),
	]).toEqual(["+17", "−100", "−33", "0", "+0.35"]);
});

test("each filter keeps its pairs: a reading differs, a check fails, judges disagree across orders, an unstable case", () => {
	const kept = (filter: Parameters<typeof pairsKept>[0]) =>
		pairsKept(filter, pairs, cases).map((each) => each.id);
	expect(kept({ all: true })).toEqual(["p1", "p2", "p3", "p4"]);
	expect(kept({ differs: "tone" })).toEqual(["p2"]);
	expect(kept({ differs: "pick" })).toEqual(["p3"]);
	expect(kept({ checkFails: true })).toEqual(["p3"]);
	expect(kept({ ordersDisagree: true })).toEqual(["p2"]);
	expect(kept({ unstable: true })).toEqual(["p2"]);
});

test("what can be shown, each with how many there are: what has none is not offered, but for what is shown now", () => {
	const words = (shown: Parameters<typeof choicesOf>[0], of = pairs) =>
		choicesOf(shown, of, cases).map((each) => each.words);
	expect(words({ all: true })).toEqual([
		"all · 4 cases · 4 pairs",
		"tone differs · 1",
		"pick differs · 1",
		"length differs · 1",
		"a check fails · 1",
		"judges disagree · 1",
		"unstable · 1",
	]);
	// two replays of one case are one case in the list
	const twice = pairs.flatMap((row) => [row, { ...row, id: `${row.id}b` }]);
	expect(words({ all: true }, twice)).toEqual([
		"all · 4 cases · 8 pairs",
		...words({ all: true }).slice(1),
	]);
	expect(choicesOf({ all: true }, pairs, cases, 9)[0]?.words).toBe(
		"all · 9 cases · 4 pairs",
	);
	const [even] = pairs;
	expect(words({ all: true }, even ? [even] : [])).toEqual([
		"all · 1 case · 1 pair",
	]);
	expect(words({ checkFails: true }, even ? [even] : [])).toEqual([
		"all · 1 case · 1 pair",
		"a check fails · 0",
	]);
	// a number pressed in the results, in its words
	expect(words({ replayWent: "better", on: "tone" })[1]).toBe(
		"tone better · 1 case",
	);
});

test("a question neither side answered is one dash, never two with an arrow", () => {
	const answered = (on: { a?: number; b?: number }) =>
		pairAnswerOf(
			{ reading: "length", grader: "programmatic", ...on },
			"original",
			"v1",
		).words;
	expect(answered({})).toBe("—");
	expect(answered({ b: 1 })).toBe("– → ✓");
});

const NO_QUESTIONS = new Map();

/** Every pair of them with a judge. */
const withJudges = (of: PairRow[]): OverviewExperiment["now"] => ({
	what: "judging",
	on: "v2",
	since: "",
	replays: of.map((each) => ({
		on: "v2",
		case: each.case,
		replay: 1,
		is: "to judge",
	})),
});

function Listed({
	of = pairs,
	now = withJudges(of),
	b = "v2",
	mainQuestion = "tone",
	numbers,
}: {
	of?: PairRow[];
	now?: OverviewExperiment["now"];
	b?: string;
	mainQuestion?: string;
	numbers?: ReadonlyMap<string, number>;
}) {
	return (
		<CaseList
			everyCase={[]}
			pairs={of}
			cases={cases}
			threads={1}
			disputed={[]}
			a="original"
			b={b}
			now={now}
			questions={NO_QUESTIONS}
			{...(numbers ? { numbers } : {})}
			mainQuestion={mainQuestion}
			choice={useCaseChoice("compare:1", of, cases)}
			shown="p1"
			onPair={() => {}}
		/>
	);
}

test("F40: an earlier comparison's list has the cases judged since on other questions, said so, in no count", () => {
	const html = renderToStaticMarkup(
		<Listed
			of={pairs.map((each) =>
				each.case === "c1"
					? each
					: { ...each, readings: [], onLaterRubric: true as const },
			)}
		/>,
	);
	expect(orderIn(html).length).toBe(4);
	expect(html).toContain("1 case<");
	expect(html).toContain(" · 3 more judged on the later rubric");
	expect(html).not.toContain("with the judges");
	expect(html).not.toContain("not judged");
});

const orderIn = (html: string) =>
	[...html.matchAll(/data-case="(c\d)"/g)].map(([, name]) => name);

test("each case is a grid: its name and its paired difference on its head line, its pairs under it, the criteria named once over all; unstable marked", () => {
	const html = renderToStaticMarkup(<Listed />);
	expect(html).toContain(">4 cases<");
	expect(html).not.toContain("1 pair<");
	expect(html).toContain("Δ −100");
	expect(html).toContain("Δ +50");
	// each mark a term whose tip says what it means (mark-tips.ts); no legend line says it beside them
	expect(
		html.match(
			/class="term xp-unstable" aria-label="unstable" type="button">±<\/button>/g,
		),
	).toHaveLength(1);
	expect(html).toMatch(/class="term "[^>]*><span class="xp-err">Δ −100</);
	expect(orderIn(html)).toEqual(["c1", "c2", "c3", "c4"]);
	expect(html).toContain('class="term told-first ab t xp-split"');
	for (const legend of [
		"how much better",
		"so one alone is not reliable",
		"picked differently",
		"marks-key",
	])
		expect(html).not.toContain(legend);
	expect(html).toContain('data-component="CaseOrder"');
	// the questions named once, in the band over every case, their difference's column with them
	expect(html.match(/data-component="CriterionName"/g)).toHaveLength(3);
	expect(html).toMatch(
		/data-component="CasesBand".*case · replay.*CriterionName.*>Δ<\/button>.*data-case=/,
	);
	expect(html).toMatch(/aria-pressed="true" data-pair="p1"/);
	// T51: the lead and its sides apart, never "pairoriginal"
	expect(html).toMatch(/case · replay(<!-- -->)? <small/);
});

test("while replays and answers come in the cases stay as listed; a cell is an outline until its answer", () => {
	const under = pairs.map((each): PairRow => {
		const readings = each.readings.map((reading) => ({
			...reading,
			...(each.id === "p1" ? {} : { pending: true as const }),
		}));
		return each.id === "p4"
			? { ...each, toReplay: true, readings }
			: { ...each, readings };
	});
	const html = renderToStaticMarkup(<Listed of={under} />);
	expect(orderIn(html)).toEqual(["c1", "c2", "c3", "c4"]);
	// T50: in words where they fit, never the version's answer before it has one
	expect(
		html.match(
			/class="ab out to-come" title="not replayed yet">not replayed yet/g,
		),
	).toHaveLength(1);
	// one a pair, over all its questions, until the first of them is answered
	expect(
		html.match(
			/class="ab out to-come" title="with the judges">with the judges/g,
		),
	).toHaveLength(2);
	expect(html).toContain(
		'title="tone: Judges graded original 3 of 5, v2 3 of 5."',
	);
	// only what no answer moves can be chosen to order them by
	expect(html).toContain(">list</option>");
	expect(html).not.toContain(">spread</option>");
});

test("a pair answered on some of its questions has a cell each: those to come stand in their own", () => {
	const [pair] = pairs as [PairRow];
	const half = {
		...pair,
		readings: pair.readings.map((reading, at) => ({
			...reading,
			...(at ? { pending: true as const } : {}),
		})),
	};
	const html = renderToStaticMarkup(<Listed of={[half]} />);
	expect(
		html.match(
			/class="ab to-come" role="img" aria-label="with the judges"[^>]*>…/g,
		),
	).toHaveLength(pair.readings.length - 1);
});

test("V1-13: replays a case, only where every case has as many: 3, 5 and 4 are never 4 each", () => {
	const rowsOf = (...counts: number[]) =>
		counts.flatMap((count, at) =>
			Array.from({ length: count }, () => ({ case: `c${at}` })),
		);
	expect(replaysToldOf(rowsOf(3, 3))).toBe("3 replays of each case");
	expect(replaysToldOf(rowsOf(1))).toBe("1 replay of each case");
	expect(replaysToldOf(rowsOf(3, 5, 4))).toBeUndefined();
	expect(replaysToldOf([])).toBeUndefined();
});

const textOf = (html: string) =>
	html
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();

/** What the count's tip says of the replays of each case. */
const replaysToldOf = (
	pairs: Parameters<typeof countFactsOf>[0]["pairs"],
): string | undefined =>
	countFactsOf({ pairs, threads: 1, picked: 0 }).find(
		({ name }) => name === "replays",
	)?.says;

/** A question the original's judges answered on a pair of its replays. */
const picked = (bShare: number) => ({
	reading: "pick",
	grader: "pairwise" as const,
	bShare,
});

test("the original's cases: the questions named over them; two replays judged against each other a row, then the one left over", () => {
	const html = renderToStaticMarkup(
		<Listed
			b="original"
			of={[
				// picked: none of it judged, and it comes first
				{ id: "p1", case: "c3", replays: [1], readings: [] },
				{ id: "p2", case: "c1", replays: [1, 2], readings: [picked(1)] },
				{ id: "p4", case: "c1", replays: [3], readings: [] },
				{ id: "p5", case: "c4", replays: [1, 2], readings: [picked(0)] },
				{ id: "p7", case: "c4", replays: [3], readings: [] },
			]}
		/>,
	);
	const rows = new Map(
		[...html.matchAll(/data-pair="(p\d)">(.*?)<\/button>/g)].map(
			([, id, row = ""]) => [id, row],
		),
	);
	const said = (id: string) => rows.get(id)?.replace(/<[^>]+>/g, "|");
	expect(html).toContain('data-criterion="pick"');
	expect(said("p1")).toBe("|1||in, not judged|");
	expect(said("p2")).toBe("|1 · 2|||≠||");
	expect(said("p4")).toBe("|3||in, not judged|");
	expect(said("p5")).toBe("|1 · 2|||≠||");
	expect(rows.get("p5")).toContain('aria-label="differs: replay 1"');
	expect(rows.get("p2")).toContain("Judges found replay 2 better, both times.");
	expect(html).not.toContain("Δ");
});

test("the original's replays each: those of a row counted, not the rows", () => {
	const row = (name: string, ...replays: number[]) => ({ case: name, replays });
	expect(
		replaysToldOf([
			row("c1", 1, 2),
			row("c1", 3),
			row("c2", 1),
			row("c2", 2),
			row("c2", 3),
		]),
	).toBe("3 replays of each case");
});

test("the cases stay narrow at any number of criteria: a number over each column, a sign in each cell, their words told", () => {
	const long = "answers-the-question-asked";
	const many = pairs.map((each) => ({
		...each,
		readings: [1, 2, 3].flatMap((at) =>
			each.readings.map((reading) => ({
				...reading,
				reading: `${long}-${reading.reading}-${at}`,
			})),
		),
	}));
	const names = many[0]?.readings.map(({ reading }) => reading) ?? [];
	const html = renderToStaticMarkup(
		<Listed
			of={many}
			numbers={new Map(names.map((name, at) => [name, at + 1]))}
		/>,
	);
	const band = html.slice(
		html.indexOf('data-component="CasesBand"'),
		html.indexOf('class="plist"'),
	);
	expect(textOf(band)).toContain("1 2 3 4 5 6");
	expect(textOf(band)).not.toContain(long);
	expect(band).toContain(`data-criterion="${long}-tone-1"`);
	const cells = [
		...html.matchAll(
			/class="ab [bat]\b[^>]*>(?:<span[^>]*aria-label="([^"]+)"[^>]*>)([^<]+)/g,
		),
	].map(([, words, short]) => `${short}: ${words}`);
	expect(new Set(cells)).toContain("↑: better");
	expect(new Set(cells)).toContain("✓ → ✕: ✓ → ✕");
	// each at its least room, whatever its name
	const wide = Number(/--wide:(\d+)px/.exec(html)?.[1]);
	expect(wide).toBeLessThan(200 + names.length * 56);
});
