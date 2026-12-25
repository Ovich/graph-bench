// The cases in the one order of the experiment's list, whatever a wave does, and the squares that stand in it too.
import { expect, test } from "bun:test";
import type {
	CaseStand,
	CaseSummary,
	PairRow,
	UntriedCase,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CaseCover } from "./case-cover";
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
const untried: UntriedCase[] = [
	{ case: "r8", recorded, original: "judged" },
	{ case: "r9" },
];
/** The experiment's list: its order is no number's. */
const EVERY = ["r3", "r8", "r1", "r2", "r9", "r4"].map((name) => ({
	case: name,
	run: `agent/${name}`,
	opens: `about ${name}`,
}));
function Listed(props: {
	pairs?: PairRow[];
	b?: string;
	stands: CaseStand[];
	untried?: UntriedCase[];
	inRound?: string[];
	picked?: true;
	threads?: number;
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
			pairs={props.pairs ?? pairs}
			cases={cases}
			threads={props.threads ?? 4}
			stands={props.stands}
			everyCase={EVERY}
			inRound={inRound}
			a="original"
			b={b}
			disputed={[]}
			questions={new Map()}
			choice={useCaseChoice(
				"v",
				props.pairs ?? pairs,
				cases,
				props.untried,
				EVERY,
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

const listedOf = (html: string) =>
	[...html.matchAll(/data-case="(r\d)"/g)].map(([, name]) => name);

test("the cases stand in the order of the experiment's list, those not tried in their places among them, before a wave, while it runs and after", () => {
	const all = EVERY.map((each) => each.case);
	for (const inRound of [undefined, ["r4", "r2"]]) {
		const html = renderToStaticMarkup(
			<Listed stands={STANDS} untried={untried} inRound={inRound} />,
		);
		expect(listedOf(html)).toEqual(all);
		expect(html.match(/class="xp-case in-round"/g) ?? []).toHaveLength(
			inRound?.length ?? 0,
		);
		expect(html).not.toContain("<h4");
	}
	// of the original too, one no line asked for yet in its place
	expect(
		listedOf(
			renderToStaticMarkup(
				<Listed b="original" stands={STANDS} pairs={pairs.slice(0, 3)} />,
			),
		),
	).toEqual(["r3", "r1", "r2", "r4"]);
});

test("the head has a square a case, always at its place, and the count in words", () => {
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
	expect(text).toContain("r8 “Hello there” not replayed, not judged");
	// which way a case went is said beside its name
	expect(html).toContain('<span class="case-went better">better</span>');
});

test("judged on every case: their count, those picked said", () => {
	const all = Array<CaseStand>(4).fill("judged");
	const own = renderToStaticMarkup(<Listed stands={all} picked />);
	expect(textOf(own)).toContain("4 cases, 1 of them picked · 1 replay each");
	expect(own).not.toContain("not tried");
});

test("judged on some of the cases, those of one thread counted once, as over all of them; not while others are on their way", () => {
	const part: CaseStand[] = ["judged", "judged", "not tried", "not tried"];
	const wordsOf = (stands: CaseStand[], threads: number) =>
		textOf(
			renderToStaticMarkup(<Listed stands={stands} threads={threads} picked />),
		);
	expect(wordsOf(part, 1)).toContain(
		"2 judged, counted as 1, 1 of them picked · 2 not tried by v1",
	);
	expect(wordsOf(part, 2)).not.toContain("counted as");
	expect(wordsOf(STANDS, 1)).not.toContain("counted as");
});

test("each square says whose case it is and how it stands", () => {
	const html = renderToStaticMarkup(
		<CaseCover
			version="original"
			stands={["judged", "not tried"]}
			cases={[
				{ case: "r1", run: "agent/r1", opens: "Hello" },
				{ case: "refused", shows: "a refund the rules forbid" },
			]}
		/>,
	);
	expect(html).toContain('class="done" title="r1 · “Hello” · judged"');
	expect(html).toContain(
		'class="no-run" title="refused · a refund the rules forbid · no run yet"',
	);
});
