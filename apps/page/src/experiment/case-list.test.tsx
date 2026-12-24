// The cases list (node-replay T13): cases ordered by their paired difference, lowest first, and turned, as recorded while
// answers come in; each a grid of its own, its unstable mark; what can be shown of them, each with its count.
import { expect, test } from "bun:test";
import type { CaseSummary, PairRow } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import {
	casesInOrder,
	choicesOf,
	deltaWords,
	firstOrderOf,
	pairsKept,
} from "./case-filters";
import { unansweredOf } from "./case-grid";
import { CaseList, replaysWordsOf, useCaseChoice } from "./case-list";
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

test("cases go lowest paired difference first by default; turned, highest first; a case without one goes last either way", () => {
	const order = firstOrderOf(cases, "tone");
	expect(order).toEqual({ by: { delta: "tone" }, lowestFirst: true });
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
	// F2: with no answer on the question that decides, or no such question, as played: never by a guard
	for (const [held, deciding] of [
		[[summary("c9", undefined, 0)], "tone"],
		[cases, "pick"],
		[cases, undefined],
	] as const)
		expect(firstOrderOf([...held], deciding).by).toEqual({ recorded: true });
	expect([
		deltaWords(-1),
		deltaWords(0.25),
		deltaWords(0),
		deltaWords(1.5),
	]).toEqual(["−1.00", "+0.25", "0.00", "+1.50"]);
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
		"all · 4",
		"tone differs · 1",
		"pick differs · 1",
		"length differs · 1",
		"a check fails · 1",
		"judgments disagreed · 1",
		"unstable · 1",
	]);
	const [even] = pairs;
	expect(words({ all: true }, even ? [even] : [])).toEqual(["all · 1"]);
	expect(words({ checkFails: true }, even ? [even] : [])).toEqual([
		"all · 1",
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

function Listed({
	of = pairs,
	unanswered = "with the judges",
	b = "v2",
	mainQuestion = "tone",
}: {
	of?: PairRow[];
	unanswered?: ReturnType<typeof unansweredOf>;
	b?: string;
	mainQuestion?: string;
}) {
	return (
		<CaseList
			pairs={of}
			cases={cases}
			threads={1}
			a="original"
			b={b}
			unanswered={unanswered}
			questions={NO_QUESTIONS}
			mainQuestion={mainQuestion}
			choice={useCaseChoice("compare:1", of, cases, mainQuestion)}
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
	expect(html).toContain("1 case · 1 replay each");
	expect(html).toContain(" · 3 more judged on the later rubric");
	expect(html).not.toContain("with the judges");
	expect(html).not.toContain("not judged");
});

const orderIn = (html: string) =>
	[...html.matchAll(/data-case="(c\d)"/g)].map(([, name]) => name);

test("each case is a grid: its name and its paired difference on its head line, its pairs under it, the criteria named once over all; unstable marked", () => {
	const html = renderToStaticMarkup(<Listed />);
	expect(html).toContain("4 cases, counted as 1 · 1 replay each");
	expect(html).not.toContain("1 pair<");
	expect(html).toContain("Δ −1.00");
	expect(html).toContain("Δ +0.50");
	// each mark a term whose tip says what it means (mark-tips.ts); no legend line says it beside them
	expect(
		html.match(
			/class="term xp-unstable" aria-label="unstable" type="button">±<\/button>/g,
		),
	).toHaveLength(1);
	expect(html).toMatch(/class="term "[^>]*><span class="xp-err">Δ −1.00</);
	expect(orderIn(html)).toEqual(["c2", "c4", "c1", "c3"]);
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
		/data-component="CasesBand".*case · pair.*CriterionName.*>Δ<\/button>.*data-case=/,
	);
	expect(html).toMatch(/aria-pressed="true" data-pair="p1"/);
	// T51: the lead and its sides apart, never "pairoriginal"
	expect(html).toMatch(/case · pair(<!-- -->)? <small/);
});

test("while replays and answers come in the cases stay as recorded; a cell is an outline, then plain, then its answer", () => {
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
			/class="ab out to-come" title="Not replayed yet">not replayed yet/g,
		),
	).toHaveLength(1);
	// one a pair, over all its questions, until the first of them is answered
	expect(
		html.match(/class="ab to-come" title="with the judges">with the judges/g),
	).toHaveLength(2);
	expect(html).toContain(
		'title="tone: Judges graded original 3 of 5, v2 3 of 5."',
	);
	// only what no answer moves can be chosen to order them by
	expect(html).toContain(">recorded</option>");
	expect(html).not.toContain(">spread</option>");
});

test("D2-4: a pair not answered says whether its judges have it, or, its line stopped, that it waits to be judged", () => {
	const [isAsked, isHalted, isUnderway] = [true, true, true];
	const none = { isAsked: false, isHalted: false, isUnderway: false };
	expect(unansweredOf(none)).toBe("not judged yet");
	expect(unansweredOf({ ...none, isHalted })).toBe("not judged yet");
	expect(unansweredOf({ ...none, isUnderway })).toBe("with the judges");
	expect(unansweredOf({ ...none, isAsked })).toBe("with the judges");
	expect(unansweredOf({ ...none, isAsked, isHalted })).toBe(
		"waiting to be judged",
	);
	const under = pairs.map(
		(each): PairRow => ({
			...each,
			readings: each.readings.map((reading) => ({
				...reading,
				pending: true as const,
			})),
		}),
	);
	const html = renderToStaticMarkup(
		<Listed of={under} unanswered="waiting to be judged" />,
	);
	expect(html).toContain(
		'class="ab to-come" title="waiting to be judged">waiting to be judged',
	);
	expect(html).not.toContain("with the judges");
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
		html.match(/class="ab to-come" title="with the judges">with the judges/g),
	).toHaveLength(pair.readings.length - 1);
});

test("V1-13: replays a case, only where every case has as many: 3, 5 and 4 are never 4 each", () => {
	const rowsOf = (...counts: number[]) =>
		counts.flatMap((count, at) =>
			Array.from({ length: count }, () => ({ case: `c${at}` })),
		);
	expect(replaysWordsOf(rowsOf(3, 3))).toBe(" · 3 replays each");
	expect(replaysWordsOf(rowsOf(1))).toBe(" · 1 replay each");
	expect(replaysWordsOf(rowsOf(3, 5, 4))).toBe("");
	expect(replaysWordsOf([])).toBe("");
});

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
	expect(said("p1")).toMatch(/^\|1\|\|not judged\|$/);
	expect(said("p2")).toMatch(/^\|1 · 2\|\|one\|$/);
	expect(said("p4")).toMatch(/^\|3\|\|not judged\|$/);
	expect(said("p5")).toMatch(/\|the other\|$/);
	expect(rows.get("p2")).toContain(
		"Judges preferred replay 2 in both judgments.",
	);
	expect(html).toMatch(/>Δ<\/button>/);
});

test("the original's band has its Δ whatever is judged and however its cases go, on the question to improve", () => {
	const html = renderToStaticMarkup(
		<Listed
			b="original"
			mainQuestion="tone"
			of={[{ id: "p1", case: "c1", replays: [1], readings: [] }]}
		/>,
	);
	expect(html).toMatch(/data-component="CasesBand".*>Δ<\/button>.*data-case=/);
});

test("the original's replays each: those of a row counted, not the rows", () => {
	const row = (name: string, ...replays: number[]) => ({ case: name, replays });
	expect(
		replaysWordsOf([
			row("c1", 1, 2),
			row("c1", 3),
			row("c2", 1),
			row("c2", 2),
			row("c2", 3),
		]),
	).toBe(" · 3 replays each");
});

test("F47: the criteria keep their names and the answers their words at any number of them; past the panel's room the cases go sideways", async () => {
	const long = "answers-the-question-asked";
	const many = pairs.map((each) => ({
		...each,
		readings: [1, 2, 3, 4].flatMap((at) =>
			each.readings.map((reading) => ({
				...reading,
				reading: `${long}-${reading.reading}-${at}`,
			})),
		),
	}));
	const html = renderToStaticMarkup(<Listed of={many} />);
	const band = html.slice(0, html.indexOf('class="plist"'));
	expect(band.replace(/<[^>]*>/g, "")).toContain(`${long}-tone-4`);
	const cells = [
		...html.matchAll(/class="ab [bat][^"]*"[^>]*>(?:<[^>]*>)*([^<]+)/g),
	].map(([, words]) => words);
	expect(new Set(cells)).toContain("better");
	expect(new Set(cells)).toContain("✓ → ✕");
	expect(
		cells.filter((words) => /^[▲▼=]|^[+−]?\d+$/.test(words ?? "")),
	).toEqual([]);
	// each at its least room, known without the panel's
	const wide = Number(/--wide:(\d+)px/.exec(html)?.[1]);
	expect(wide).toBeGreaterThan(12 * 80);
});
