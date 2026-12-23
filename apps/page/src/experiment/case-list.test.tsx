// The cases list (node-replay T13): cases ordered by their paired difference, lowest first, and turned, as recorded while
// answers come in; each a grid of its own, its unstable mark; what can be shown of them, each with its count.
import { expect, test } from "bun:test";
import {
	type CaseSummary,
	deltaWords,
	type PairRow,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import {
	casesInOrder,
	choicesOf,
	firstOrderOf,
	pairsKept,
} from "./case-filters";
import { unansweredOf } from "./case-grid";
import { CaseList, useCaseChoice } from "./case-list";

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

test("cases go lowest paired difference first by default; turned, highest first; a case without one goes last either way", () => {
	const order = firstOrderOf(cases);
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
	expect(firstOrderOf([summary("c9", undefined, 0)]).by).toEqual({
		name: true,
	});
	expect([
		deltaWords(-1),
		deltaWords(0.25),
		deltaWords(0),
		deltaWords(1.5),
	]).toEqual(["−1", "+0.25", "0", "+1.5"]);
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
	expect(words({ went: "worse", on: "tone" })[1]).toBe("tone worse · 1 case");
});

const NO_QUESTIONS = new Map();

function Listed({
	of = pairs,
	unanswered = "with the judges",
}: {
	of?: PairRow[];
	unanswered?: ReturnType<typeof unansweredOf>;
}) {
	return (
		<CaseList
			pairs={of}
			cases={cases}
			threads={1}
			a="original"
			b="v2"
			unanswered={unanswered}
			questions={NO_QUESTIONS}
			choice={useCaseChoice("compare:1", of, cases)}
			shown="p1"
			onPair={() => {}}
		/>
	);
}

const orderIn = (html: string) =>
	[...html.matchAll(/data-case="(c\d)"/g)].map(([, name]) => name);

test("each case is a grid: its name and its paired difference on its head line, its pairs under it, the criteria named once over all; unstable marked", () => {
	const html = renderToStaticMarkup(<Listed />);
	expect(html).toContain("4 cases from 1 conversation · 1 replay each");
	expect(html).not.toContain("1 pair<");
	expect(html).toContain("Δ −1");
	expect(html).toContain("Δ +0.5");
	// each mark explains itself in its tip (SQ11, §4.1 item 5): no legend over the cases
	expect(
		html.match(/aria-label="unstable: its replays answered very differently"/g),
	).toHaveLength(1);
	expect(html).not.toContain("marks-key");
	expect(orderIn(html)).toEqual(["c2", "c4", "c1", "c3"]);
	// split: the two picks, one a half, said whole for who does not see it (§4.1 item 7)
	expect(html).toMatch(
		/class="noise-tip-mark ab t xp-split"[^>]*aria-label="judgments disagreed: /,
	);
	expect(html).toContain('class="half b">▲<span class="half-name"> v2');
	expect(html).toContain('data-component="CaseOrder"');
	// the questions named once, in the band over every case, their difference's column with them
	expect(html.match(/data-component="CriterionName"/g)).toHaveLength(3);
	expect(html).toMatch(
		/data-component="CasesBand".*case · pair.*CriterionName.*>Δ<\/span>.*data-case=/,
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
	// hollow, at its final size, until replayed; then one hollow box over its cells while its judges answer (§4.1 item 8)
	expect(
		html.match(
			/class="noise-tip-mark ab out to-come"[^>]*aria-label="not replayed yet"><\/span>/g,
		),
	).toHaveLength(3);
	expect(
		html.match(/class="noise-tip-mark ab to-come pend"[^>]*>with the judges/g),
	).toHaveLength(2);
	expect(html).toContain(
		'title="tone: Judges graded original 3 of 5, v2 3 of 5."',
	);
	// only what no answer moves can be chosen to order them by
	expect(html).toContain(">recorded</option>");
	expect(html).not.toContain(">spread</option>");
});

test("D2-4: a pair not answered says whether its judges have it, or, its line stopped, that it waits to be judged", () => {
	expect(unansweredOf({ isAsked: false, isHalted: false })).toBe(
		"not judged yet",
	);
	expect(unansweredOf({ isAsked: true, isHalted: false })).toBe(
		"with the judges",
	);
	expect(unansweredOf({ isAsked: true, isHalted: true })).toBe(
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
	expect(html).toMatch(
		/class="noise-tip-mark ab to-come pend"[^>]*>waiting to be judged/,
	);
	expect(html).not.toContain("with the judges");
});

/** A round in waves: the quick look on c1, wave 1 the conversation of c1 and c2, judged; wave 2 (c3) left by a stop. */
const waved = {
	pairs: (["p1 c1", "p2 c1", "p3 c2", "p4 c2", "p5 c3", "p6 c3"] as const).map(
		(each): PairRow => {
			const [id = "", name = ""] = each.split(" ");
			return {
				id,
				case: name,
				...(name === "c3" ? { toReplay: true as const } : {}),
				readings: [
					{ reading: "tone", grader: "pairwise", bShare: 1 },
					{ reading: "kind", grader: "pairwise", bShare: 0.5 },
				],
			};
		},
	),
	cases: (["c1 k1", "c2 k1", "c3 k2"] as const).map((each): CaseSummary => {
		const [name = "", conversation = ""] = each.split(" ");
		return {
			case: name,
			conversation,
			label: `${name}'s business case`,
			pairs: 2,
			deltas: [],
			spread: { value: 0 },
			unstable: false,
		};
	}),
	round: {
		waves: [
			{
				wave: 0,
				conversations: [{ key: "k1" }, { key: "k2" }],
				cases: ["c1"],
				replays: { done: 1, of: 1 },
				judgments: { done: 4, of: 4 },
				state: "judged" as const,
				tally: { won: 1, of: 1, words: "not won: 0 of 1 judged" },
			},
			{
				wave: 1,
				conversations: [{ key: "k1", label: "hotel · 2 turns" }],
				cases: ["c1", "c2"],
				replays: { done: 3, of: 3 },
				judgments: { done: 12, of: 12 },
				state: "judged" as const,
				tally: { won: 0, of: 1, words: "not won: 1 of 1 judged" },
				decidedStop: true as const,
			},
			{
				wave: 2,
				conversations: [{ key: "k2", label: "nurse · 1 turn" }],
				cases: ["c3"],
				replays: { done: 0, of: 2 },
				judgments: { done: 0, of: 8 },
				state: "not replayed" as const,
			},
		],
		replays: { done: 4, of: 6 },
		judgments: { done: 16, of: 24 },
		outcome: { kind: "steer" as const, word: "can't tell", final: true },
	},
	heldBack: [
		{
			key: "k9",
			label: "it · 2 turns",
			cases: [
				{ case: "c8", label: "c8's business case" },
				{ case: "c9", label: "c9's business case" },
			],
		},
	],
};

/** What the markup says, its tags cut. */
const textOf = (html: string) =>
	html
		.replace(/<!-- -->/g, "")
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.trim();

function Waved() {
	return (
		<CaseList
			pairs={waved.pairs}
			cases={waved.cases}
			threads={2}
			a="original"
			b="v2"
			unanswered="with the judges"
			questions={NO_QUESTIONS}
			choice={useCaseChoice("compare:2", waved.pairs, waved.cases)}
			onPair={() => {}}
			round={waved.round}
			heldBack={waved.heldBack}
		/>
	);
}

test("SQ11: a round in waves lists its cases in the pick's order under a band a wave; what a stop left and what is held back folded under their own bands; no legend", () => {
	const html = renderToStaticMarkup(<Waved />);
	const text = textOf(html);
	// the quick look's band over c1 with its one pair; wave 1's over c1's other pair and c2's
	expect(text).toContain("Quick look · wave 0 · 1 case, one replay each");
	expect(text).toContain(
		"Wave 1 · 1 conversation · 2 cases decided the stop not won: 1 of 1 judged",
	);
	const order = [
		...html.matchAll(
			/data-component="(WaveBand|NotReplayedBand|HeldBackBand)"|data-case="(c\d)" data-wave="(\d)"|data-pair="(p\d)"/g,
		),
	].map(([, band, name, wave, pair]) => band ?? pair ?? `${name}@${wave}`);
	expect(order).toEqual([
		"WaveBand",
		"c1@0",
		"p1",
		"WaveBand",
		"c1@1",
		"p2",
		"c2@1",
		"p3",
		"p4",
		"NotReplayedBand",
		"HeldBackBand",
	]);
	expect(html).toContain('id="wave-band-0"');
	expect(html).toContain('id="wave-band-not-replayed"');
	// what the stop left: its waves, conversations, cases, folded; after a stop only --full goes on
	expect(text).toContain(
		"Not replayed · wave 2 · 1 conversation a later round can add them gbench try v2 --full ⧉ 1 case · show",
	);
	expect(text).toContain("k2 nurse · 1 turn · 1 case");
	expect(text).not.toContain("c3's business case");
	// held back for finish, folded the same way
	expect(text).toContain(
		"Held back · 1 conversation · 2 cases read only by gbench finish 2 cases · show",
	);
	expect(html).not.toContain("marks-key");
});
