// A version's cases in their groups, from its first replay on, and the squares that say the same (runs-cases-waves#D37).
import { expect, test } from "bun:test";
import type {
	CaseStand,
	CaseSummary,
	PairRow,
	UntriedCase,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CaseCover } from "./case-cover";
import { inGroups, listedIn } from "./case-groups";
import { CaseList, useCaseChoice } from "./case-list";

const answered = [{ reading: "tone", grader: "pairwise" as const, bShare: 1 }];
const row = (
	id: string,
	name: string,
	more: Partial<PairRow> = {},
): PairRow => ({
	id,
	case: name,
	readings: answered,
	...more,
});
const summary = (
	name: string,
	more: Partial<CaseSummary> = {},
): CaseSummary => ({
	case: name,
	pairs: 1,
	deltas: [],
	spread: { value: 0 },
	unstable: false,
	...more,
});
const recorded = { opens: "Hello there", said: "", at: "2026-12-24T10:00:00Z" };
const textOf = (html: string) =>
	html
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();

const pairs = [
	row("p1", "r1"),
	row("p2", "r2", { toReplay: true, readings: [] }),
	row("p3", "r3"),
	row("p4", "r4", { readings: [{ ...answered[0], pending: true } as never] }),
];
const byCase = [...Map.groupBy(pairs, (each) => each.case)];

test("the wave at work first, then those judged, then those replayed or asked and not judged; the keys go through them in that order", () => {
	const shape = (inRound?: string[]) =>
		inGroups(byCase, pairs, inRound).map(({ stand, byCase: its }) => [
			stand,
			...its.map(([name]) => name),
		]);
	expect(shape(["r3", "r2"])).toEqual([
		["in this wave", "r2", "r3"],
		["judged", "r1"],
		["not judged", "r4"],
	]);
	expect(shape()).toEqual([
		["judged", "r1", "r3"],
		["not judged", "r2", "r4"],
	]);
	// the version's own stands are ahead of the pairs read before them, as in its squares: no case is said two ways
	expect(
		inGroups(
			byCase,
			pairs,
			undefined,
			new Map([
				["r2", "judged"],
				["r4", "not tried"],
			]),
		).map(({ stand, byCase: its }) => [stand, ...its.map(([name]) => name)]),
	).toEqual([
		["judged", "r1", "r2", "r3"],
		["not judged", "r4"],
	]);
	// one of the wave judged before it ends stays with the wave
	expect(
		inGroups(byCase, pairs, ["r1", "r2"], new Map([["r1", "judged"]]))[0],
	).toEqual({ stand: "in this wave", byCase: byCase.slice(0, 2) });
	expect(listedIn(inGroups(byCase, pairs, ["r3"])).map(({ id }) => id)).toEqual(
		["p3", "p1", "p2", "p4"],
	);
});

const untried: UntriedCase[] = [
	{ case: "r8", recorded, original: "judged" },
	{ case: "r9" },
];
function Listed(props: {
	b?: string;
	stands: CaseStand[];
	untried?: UntriedCase[];
	inRound?: string[];
	picked?: true;
}) {
	const { b = "v1", inRound } = props;
	const cases = ["r1", "r2", "r3", "r4"].map((name) =>
		summary(
			name,
			name === "r1"
				? { goal: "better", ...(props.picked ? { picked: true } : {}) }
				: {},
		),
	);
	return (
		<CaseList
			pairs={pairs}
			cases={cases}
			threads={4}
			stands={props.stands}
			everyCase={["r1", "r2", "r3", "r4", "r8", "r9"].map((name) => ({
				case: name,
				opens: `about ${name}`,
			}))}
			untried={props.untried}
			inRound={inRound}
			a="original"
			b={b}
			disputed={[]}
			questions={new Map()}
			choice={useCaseChoice(
				"v",
				pairs,
				cases,
				undefined,
				inRound,
				undefined,
				b === "original",
			)}
			onPair={() => {}}
		/>
	);
}
const STANDS: CaseStand[] = [
	"judged",
	"in this wave",
	"judged",
	"not judged",
	"not tried",
	"not tried",
];

test("the head has a square a case, always at its place, and the count in words; every group its band and its count", () => {
	const html = renderToStaticMarkup(
		<Listed stands={STANDS} untried={untried} inRound={["r2"]} />,
	);
	expect(html).toContain(
		'aria-label="2 judged, 1 running, 1 not judged, 2 not tried by v1"',
	);
	const text = textOf(html);
	expect(text).toContain(
		"2 judged · 1 running · 1 not judged · 2 not tried by v1",
	);
	expect(
		[...html.matchAll(/<h4 class="case-band"[^>]*>(.*?)<\/h4>/g)].map(
			([, words = ""]) => words.replace(/<!-- -->/g, ""),
		),
	).toEqual([
		'<button class="term " type="button">In this wave</button> · 1',
		"Judged · 2",
		"Not judged · 1",
		"Not tried by v1 · 2",
	]);
	expect(text).toContain(
		"Recorded, and 1 of 2 replayed on the original. Not replayed on v1, not judged.",
	);
	expect(text).toContain("r8 “Hello there” not replayed, not judged");
	// which way a case went is said beside its name
	expect(html).toContain('<span class="case-went better">better</span>');
});

test("judged on every case: their count, those picked said; at rest too the cases have their band; the original's alone have none", () => {
	const all = Array<CaseStand>(4).fill("judged");
	const own = renderToStaticMarkup(<Listed stands={all} picked />);
	expect(textOf(own)).toContain("4 cases, 1 of them picked · 1 replay each");
	expect(own).toContain('data-stand="judged"');
	expect(own).not.toContain("not tried");
	expect(
		renderToStaticMarkup(<Listed b="original" stands={all} />),
	).not.toContain("case-band");
});

test("each square says whose case it is and how it stands", () => {
	const html = renderToStaticMarkup(
		<CaseCover
			version="original"
			stands={["judged", "not tried"]}
			cases={[{ case: "r1", opens: "Hello" }, { case: "r2" }]}
		/>,
	);
	expect(html).toContain('class="done" title="“Hello” · judged"');
	expect(html).toContain('class="open" title="r2 · not tried by the original"');
});
