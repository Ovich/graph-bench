// The cases in the one order of the experiment's list, whatever a wave does, and the squares that stand in it too.
import { expect, test } from "bun:test";
import type {
	CaseStand,
	CaseSummary,
	PairRow,
	UntriedCase,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CaseCover, inWorkWords } from "./case-cover";
import { CaseList, countFactsOf, useCaseChoice } from "./case-list";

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

test("while a criterion added is judged alone, the count says how many criteria are judged, never that nothing is", () => {
	const added = { ...answered[0], reading: "how well" } as never;
	const withAdded = (isIn: (at: number) => boolean) =>
		["r1", "r2", "r3", "r4"].map((name, at) =>
			row(`p${at + 1}`, name, {
				readings: [
					...answered,
					isIn(at) ? added : { ...(added as object), pending: true },
				] as never,
			}),
		);
	const said = (stands: CaseStand[], isIn: (at: number) => boolean) =>
		textOf(
			renderToStaticMarkup(
				<Listed stands={stands} pairs={withAdded(isIn)} inRound={["r1"]} />,
			),
		);
	const of = answered.length + 1;
	const waiting = Array<CaseStand>(4).fill("replayed");
	expect(said(waiting, () => false)).toContain(
		`4 replayed · ${of - 1} of ${of} criteria judged`,
	);
	// from the first case with every answer on, the cases are counted
	expect(said(["judged", ...waiting.slice(1)], (at) => !at)).toContain(
		"4 replayed · 1 judged",
	);
});

test("the head has a square a case, always at its place, and the count in words", () => {
	const html = renderToStaticMarkup(
		<Listed stands={STANDS} untried={untried} inRound={["r2"]} />,
	);
	expect(html).toContain(
		'aria-label="2 judged, 1 running, 1 not judged, 2 not tried by v1"',
	);
	const text = textOf(html);
	expect(text).toContain("2 replayed · 2 judged · 2 not tried by v1");
	expect(text).toContain("r8 “Hello there” not replayed, not judged");
	// which way a case went is said beside its name
	expect(html).toContain('<span class="case-went better">better</span>');
});

test("a square in work fills as its replays come in, each said; the count is of the cases with all of theirs", () => {
	const html = renderToStaticMarkup(
		<CaseCover
			version="v1"
			stands={["in this wave", "in this wave", "replayed", "judged"]}
			replaysIn={[
				{ in: 0, of: 3 },
				{ in: 2, of: 3 },
				{ in: 3, of: 3 },
				{ in: 3, of: 3 },
			]}
			cases={EVERY.slice(0, 4)}
		/>,
	);
	const squares = html.match(/<i [^>]*>/g) ?? [];
	expect(squares[0]).toContain('style="--in:0%"');
	expect(squares[0]).toContain("running · 0 of 3 replays in");
	expect(squares[1]).toContain('style="--in:67%"');
	expect(squares[1]).toContain("running · 2 of 3 replays in");
	for (const whole of squares.slice(2)) expect(whole).not.toContain("--in");
	const [ran, waits, judged, untried] = [
		"in this wave",
		"replayed",
		"judged",
		"not tried",
	] as const;
	// one count for both: what is run is judged too
	expect(inWorkWords([ran, waits, judged, untried])).toEqual({
		replayed: "2 replayed",
		judged: "1 judged",
		isReplaying: true,
	});
	expect(inWorkWords([waits, judged])).toMatchObject({
		replayed: "2 replayed",
		judged: "1 judged",
		isReplaying: false,
	});
	// a line stopped before all replays of a case were in: never told as replayed
	expect(inWorkWords([waits, "partly replayed", judged])).toEqual({
		replayed: "2 replayed",
		partly: "1 partly",
		judged: "1 judged",
		isReplaying: false,
	});
	expect(inWorkWords([judged, untried])).toBeUndefined();
});

test("judged on every case: the boxes say it, with no words beside them", () => {
	const all = Array<CaseStand>(4).fill("judged");
	const own = renderToStaticMarkup(<Listed stands={all} picked />);
	expect(textOf(own)).toStartWith("Cases show all");
	expect(own).toContain('aria-label="4 judged"');
	expect(own).not.toContain("not tried");
});

test("as many boxes as the list has cases: those of another comparison have none here; what is in work in this one keeps its words", () => {
	const elsewhere = Array<CaseStand>(4).fill("in another comparison");
	const done = renderToStaticMarkup(
		<Listed stands={[...elsewhere, "judged", "judged"]} />,
	);
	expect(done).toContain('aria-label="2 judged"');
	expect(done.match(/<i /g)).toHaveLength(2);
	expect(done.match(/class="done"/g)).toHaveLength(2);
	expect(textOf(done)).toStartWith("Cases show all");
	const atWork = renderToStaticMarkup(
		<Listed
			stands={[...elsewhere, "replayed", "judged"]}
			inRound={["r3", "r4"]}
		/>,
	);
	expect(textOf(atWork)).toContain("Cases 2 replayed · 1 judged");
	expect(atWork).toContain('class="replayed"');
});

test("judged on some of the cases: the number judged and not tried alone; the replays, what they count as and those picked on its tip", () => {
	const part: CaseStand[] = ["judged", "judged", "not tried", "not tried"];
	const text = textOf(
		renderToStaticMarkup(<Listed stands={part} threads={1} picked />),
	);
	expect(text).toContain("Cases 2 judged · 2 not tried by v1");
	expect(text).not.toContain("count as");
	const facts = { pairs: [], cases: 10, threads: 8, picked: 0 };
	expect(countFactsOf(facts)).toEqual([
		{
			name: "in a result",
			says: "these 10 cases count as 8: those of one thread, or with the same input, count once",
		},
	]);
	expect(countFactsOf({ ...facts, threads: 10 })).toEqual([]);
	// not while others are on their way
	expect(countFactsOf({ ...facts, cases: undefined, picked: 2 })).toEqual([
		{ name: "picked", says: "2 of them by name" },
	]);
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
