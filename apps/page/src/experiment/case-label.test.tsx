// SQ12 (sequential-testing §4.1 item 6): each case's head in two lines, its business case under its id, the tip the input
// whole, the original's recorded output and the conversation, `Open the case →` once a pair is replayed; each
// conversation's heading over its first case while the cases go as recorded.
import { expect, test } from "bun:test";
import type {
	CaseSummary,
	ComparisonDetail,
	PairRow,
} from "@graph-bench/contracts";
import { conversationHeadWordsOf } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CaseGrid } from "./case-grid";
import { caseLabelTipOf } from "./case-label";
import { CaseList, useCaseChoice } from "./case-list";

const LABEL = "Hotel receptionist moving to front-office manager · turn 3";

const summaryOf = (name: string, more: Partial<CaseSummary> = {}) =>
	({
		case: name,
		pairs: 1,
		deltas: [],
		spread: { value: 0 },
		unstable: false,
		...more,
	}) satisfies CaseSummary;

const rowOf = (id: string, name: string, toReplay = false): PairRow => ({
	id,
	case: name,
	...(toReplay ? { toReplay: true as const } : {}),
	readings: [{ reading: "tone", grader: "single", pending: true }],
});

const HEADS: NonNullable<ComparisonDetail["conversationHeads"]> = [
	{
		key: "dec20-7a10",
		label: "Hotel receptionist moving to front-office manager",
		turns: 9,
		recordedAt: "2026-12-20T09:00:00.000Z",
		cases: ["dec20-7a10-a", "dec20-7a10-b"],
	},
	{
		key: "dec19-0b3e",
		label: "nurse · 3 turns",
		turns: 3,
		cases: ["dec19-0b3e-a"],
	},
];

const gridHtml = (summary: CaseSummary | undefined, rows: PairRow[]) =>
	renderToStaticMarkup(
		<CaseGrid
			name="dec20-7a10-a"
			rows={rows}
			{...(summary ? { summary } : {})}
			a="original"
			b="v2"
			unanswered="not judged yet"
			isCompact={false}
			onPair={() => {}}
		/>,
	);

test("SQ12: a case's head is two lines in every state, its label on the second, the whole label told", () => {
	const labelled = gridHtml(summaryOf("dec20-7a10-a", { label: LABEL }), [
		rowOf("p1", "dec20-7a10-a"),
	]);
	expect(labelled).toMatch(
		/class="xp-case-head">.*dec20.*data-component="CaseLabel"[^>]*>Hotel receptionist/,
	);
	expect(labelled).toContain(`aria-label="${LABEL}. Open the case"`);
	// not replayed yet, and with no label at all: the second line is there all the same, nothing to open
	for (const html of [
		gridHtml(summaryOf("dec20-7a10-a", { label: LABEL }), [
			rowOf("p1", "dec20-7a10-a", true),
		]),
		gridHtml(undefined, [rowOf("p1", "dec20-7a10-a", true)]),
	]) {
		expect(html).toContain('data-component="CaseLabel"');
		expect(html).not.toContain("Open the case");
	}
});

test("SQ12: the label's tip says the input whole, the original's recorded output and the conversation; it opens the case", () => {
	const opened: string[] = [];
	const tip = caseLabelTipOf({
		name: "dec20-7a10-a",
		summary: summaryOf("dec20-7a10-a", {
			label: LABEL,
			input: "I run the front desk of a 40-room hotel",
			recordedOutput: "You already lead the shift…",
		}),
		conversation: { key: "dec20-7a10", turns: 9 },
		open: () => opened.push("p1"),
	});
	expect(tip.title).toBe(LABEL);
	expect(tip.rows).toEqual([
		["input", "“I run the front desk of a 40-room hotel”"],
		["recorded output", "You already lead the shift…"],
		["conversation", "dec20-7a10 · 9 turns"],
	]);
	expect(tip.act?.words).toBe("Open the case →");
	tip.act?.onAct();
	expect(opened).toEqual(["p1"]);
	// nothing replayed: no step to the case; no label: its name
	const bare = caseLabelTipOf({ name: "dec20-7a10-a" });
	expect(bare.act).toBeUndefined();
	expect(bare.title).toBe("dec20-7a10-a");
});

const LISTED = ["dec20-7a10-a", "dec20-7a10-b", "dec19-0b3e-a"];

function Listed() {
	const pairs = LISTED.map((name, at) => rowOf(`p${at + 1}`, name));
	const cases = LISTED.map((name) => summaryOf(name));
	return (
		<CaseList
			pairs={pairs}
			cases={cases}
			threads={2}
			a="original"
			b="v2"
			unanswered="not judged yet"
			questions={new Map()}
			choice={useCaseChoice("compare:1", pairs, cases)}
			conversationHeads={HEADS}
			onPair={() => {}}
		/>
	);
}

test("SQ12: each conversation's heading over its first case, once, while the cases go as recorded", () => {
	expect(conversationHeadWordsOf(HEADS[0] as (typeof HEADS)[0])).toMatch(
		/^ · 9 turns · recorded 20 Dec$/,
	);
	expect(conversationHeadWordsOf({ turns: 3 })).toBe(" · 3 turns");
	const html = renderToStaticMarkup(<Listed />);
	const order = [
		...html.matchAll(
			/data-component="ConversationHead"[^>]*><b>([^<]+)<|data-case="([^"]+)"/g,
		),
	].map(([, head, name]) => head ?? name);
	expect(order).toEqual([
		"Hotel receptionist moving to front-office manager",
		"dec20-7a10-a",
		"dec20-7a10-b",
		"nurse · 3 turns",
		"dec19-0b3e-a",
	]);
});
