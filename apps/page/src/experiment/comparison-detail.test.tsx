// The comparison detail (node-replay T11): its states (none, judges waiting, verdicts in, a keep confirmed), its places,
// and the split between the comparison and the pair (keys, drag, reset, kept).
import { expect, test } from "bun:test";
import type {
	ComparisonDetail,
	CriterionVerdict,
	ExperimentState,
	JudgeStanding,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import {
	ComparisonColumn,
	ComparisonEmpty,
	pairAfterKey,
	VersionsTab,
} from "./comparison-detail";
import {
	comparisonAddressOf,
	experimentsPlaceOf,
	isExperimentsAddress,
	LABS_ADDRESS,
	wizardAddressOf,
} from "./experiment-places";
import { verdictRangeOf } from "./overview-figures";
import {
	keptPairWidth,
	PAIR_WIDTH_BEGIN,
	PAIR_WIDTH_KEY,
	pairWidthAfterKey,
	pairWidthAtPointer,
} from "./pair-split";
import { PairView } from "./pair-view";
import { figureWords, IntervalBar } from "./verdict-parts";

const experiment = {
	n: 1,
	address: "exp:1",
	question: "Is the reply warmer?",
	phase: "running",
	opened: "2026-12-18T10:00:00.000Z",
	steps: [],
	versions: [
		{ name: "original", commit: "a41c9e2", original: true },
		{ name: "v2", commit: "7d02b11", original: false },
	],
	spent: 0.42,
	samples: { own: 12, reused: 0 },
	asks: [],
	decisions: [],
	keeps: [],
	rubrics: [],
} as unknown as ExperimentState;

const tone = (judged: boolean): CriterionVerdict => ({
	reading: "tone",
	criterion: "tone",
	grader: "pairwise",
	nodes: ["write"],
	answered: { count: judged ? 12 : 0, of: 12 },
	n: judged ? 6 : 0,
	cases: judged ? 6 : 0,
	needed: 6,
	moved: { up: judged ? 5 : 0, down: judged ? 1 : 0 },
	...(judged ? { winRate: { value: 1, low: 0.54, high: 1 } } : {}),
	standing: judged ? "better" : "not judged yet",
	deltas: [],
});

const detailOf = (
	judged: boolean,
	changes: Partial<ExperimentState> = {},
): ComparisonDetail => ({
	comparison: {
		n: 3,
		address: "compare:3",
		experiment: 1,
		a: "original",
		b: "v2",
		selfCheck: false,
		at: "2026-12-18T11:00:00.000Z",
		pairs: 2,
		cases: 2,
		threads: 2,
		files: [
			{
				path: "pairwise-tone-1.txt",
				answers: "pairwise-tone-1.jsonl",
				reading: "tone",
				items: 2,
				answered: judged ? 2 : 0,
			},
		],
		verdicts: [tone(judged)],
		confidence: 0.95,
		rubric: 1,
		rubricNow: 1,
		leftOut: [],
		checksFailed: [],
	},
	experiment: { ...experiment, ...changes },
	standings: [
		{ name: "original", verdicts: [] },
		{ name: "v2", why: "warmer words", verdicts: [tone(judged)] },
	],
	versions: {
		a: {
			name: "original",
			ref: "main",
			commit: "a41c9e2",
			original: true,
			changes: [],
		},
		b: {
			name: "v2",
			ref: "wt/warm",
			commit: "7d02b11",
			why: "warmer words",
			original: false,
			changes: [{ path: "prompts/write.md", added: 4, removed: 1 }],
		},
	},
	node: { name: "write", graph: "agent_js" },
	siblings: [{ n: 3, a: "original", b: "v2", at: "2026-12-18T11:00:00.000Z" }],
	sentWith: { model: "claude-haiku-5-5", effort: "low" },
	pairs: ["p1", "p2"].map((id) => ({
		id,
		case: "c1",
		readings: [
			{
				reading: "tone",
				criterion: "tone",
				grader: "pairwise" as const,
				...(judged ? { bShare: 1 } : {}),
			},
		],
	})),
	tallies: [
		{
			reading: "tone",
			wtl: judged
				? { wins: 2, ties: 0, losses: 0 }
				: { wins: 0, ties: 0, losses: 0 },
		},
	],
	cases: [
		{
			case: "c1",
			pairs: 2,
			wtl: judged
				? { wins: 2, ties: 0, losses: 0 }
				: { wins: 0, ties: 0, losses: 0 },
			deltas: [],
			spread: { value: 0 },
			unstable: false,
		},
	],
});

const columnOf = (detail: ComparisonDetail) =>
	renderToStaticMarkup(
		<ComparisonColumn
			detail={detail}
			pair="p1"
			onComparison={() => {}}
			onPair={() => {}}
		/>,
	);

test("no comparison: said, with the line that draws one; still reading: said so", () => {
	expect(
		renderToStaticMarkup(
			<ComparisonEmpty comparison={9} problem="404 no comparison 9" />,
		),
	).toContain("No comparison compare:9");
	expect(renderToStaticMarkup(<ComparisonEmpty comparison={9} />)).toContain(
		"Reading compare:9",
	);
});

test("judges waiting: judging, the files waiting and the answers in, each criterion not judged yet", () => {
	const html = columnOf(detailOf(false));
	expect(html).toContain("Comparison between original and v2");
	expect(html).toContain("judging");
	expect(html).toContain("1 judge file waiting · 0/2 answers in");
	expect(html).toContain("not judged yet");
	expect(html).toContain("0/12 in");
	expect(html).toContain("sent with claude-haiku-5-5 · low");
	expect(html).toContain('data-component="NodeCases"');
});

test("verdicts in: judged, each criterion's figure with its interval, the pairs' picks", () => {
	const html = columnOf(detailOf(true));
	expect(html).toContain("judged");
	expect(html).not.toContain("judge file waiting");
	expect(html).toContain("100 %");
	expect(html).toContain("54–100");
	expect(html).toContain(">W·T·L<");
	expect(html).toMatch(/>2·0·0</);
	expect(html).not.toContain("12/12 in");
	expect(html).toContain(">better<");
	expect(html).toContain("v2 vs original a41c9e2 · 1 file +4 −1");
	expect(html).toMatch(/class="ab b"[^>]*>v2</);
});

test("the header's tabs: comparisons chosen, versions counted with their commits", () => {
	const html = columnOf(detailOf(true));
	expect(html).toMatch(
		/role="tab" aria-selected="true"[^>]*>Comparisons <span>1<\/span>/,
	);
	expect(html).toMatch(
		/role="tab" aria-selected="false" title="original: a41c9e2 · v2: 7d02b11"[^>]*>Versions <span>2<\/span>/,
	);
});

test("the versions in the order they joined, each with its marks against the original and its last decision", () => {
	const worse = { ...tone(true), standing: "worse" as const };
	const at = "2026-12-18T11:30:00.000Z";
	const names = ["original", "v3", "v2"];
	const html = renderToStaticMarkup(
		<VersionsTab
			detail={{
				...detailOf(true, {
					versions: names.map((name) => ({
						name,
						commit: "7d02b11",
						original: name === "original",
					})),
					decisions: [
						{ n: 1, version: "v3", kind: "keep", reason: "warmer", at },
						{ n: 2, version: "v3", kind: "confirmed", reason: "again", at },
					],
				}),
				standings: [
					{ name: "original", verdicts: [] },
					{ name: "v3", why: "shorter", verdicts: [tone(true)] },
					{
						name: "v2",
						why: "warmer",
						verdicts: [worse, { ...tone(false), reading: "clear" }],
					},
				],
			}}
			onComparison={() => {}}
		/>,
	);
	const rows = html.split('class="xd-version"').slice(1);
	expect(html).toMatch(/xo-mxh.*title="tone">tone</);
	expect(rows.map((row) => /standing-([\w]+)/.exec(row)?.[1])).toEqual(names);
	expect(rows[0]).not.toContain("xd-mark ");
	expect(rows[1]).toMatch(/xd-mark ok"[^>]*>▲/);
	expect(rows[1]).toMatch(/title="again">confirmed</);
	expect(rows[2]).toMatch(/xd-mark err"[^>]*>▼.*xd-mark eq"[^>]*>·/);
	expect(rows[2]).not.toContain("confirmed");
});

test("how sure a verdict is: the versions tried then and since, its interval, the look; the parent's verdict beside", () => {
	const detail = detailOf(true);
	const html = columnOf({
		...detail,
		comparison: {
			...detail.comparison,
			tried: 3,
			byChance: "1 in 13",
			triedSince: 2,
			beside: { version: "v1", n: 2, verdicts: [tone(true)] },
		},
	});
	expect(html).toContain("3 versions tried · 2 since · 95 % intervals");
	expect(html).toContain("about 1 in 13 reads better");
	expect(html).toMatch(/vs v1.*against v1/);
	const look = columnOf({
		...detail,
		comparison: { ...detail.comparison, tried: 1, look: 2, confidence: 0.975 },
	});
	expect(look).toContain("1 version tried · look 2 · 97.5 % intervals");
	expect(look).toContain(">test set<");
	expect(html).not.toContain(">test set<");
	expect(columnOf(detail)).not.toContain("tried");
});

test("a keep confirmed: the decision says it, with the reason and what confirmed it", () => {
	const detail = detailOf(true, {
		decisions: [
			{
				n: 1,
				version: "v2",
				kind: "keep",
				reason: "warmer, facts held",
				comparison: 3,
				at: "2026-12-18T11:30:00.000Z",
			},
		],
		keeps: [
			{
				version: "v2",
				state: "confirmed",
				reason: "warmer, facts held",
				found: "compare:4 on the test set",
			},
		],
	});
	const html = columnOf(detail);
	expect(html).toContain('data-component="Decision"');
	expect(html).toContain("kept · confirmed");
	expect(html).toContain("warmer, facts held");
	expect(html).toContain("compare:4 on the test set");
	expect(html).toContain('class="decision ok"');
	// what got worse stands in the same box, which is then not all green
	const mixed = columnOf({
		...detail,
		standings: [
			{
				name: "v2",
				verdicts: [],
				worse: [
					{ reading: "kind", on: "tuning cases" },
					{ reading: "kind", on: "test set" },
				],
			},
		],
	});
	expect(mixed).toContain("kind (tuning cases, test set)");
	expect(mixed).toContain('class="decision mixed"');
});

test("a guardrail's cases and a check's new failures stand beside the verdict, the cases lost under a better one", () => {
	const detail = detailOf(true);
	const html = columnOf({
		...detail,
		comparison: {
			...detail.comparison,
			verdicts: [
				tone(true),
				{
					...tone(true),
					reading: "length",
					standing: "no clear difference",
					guardrail: "drop not clear",
					moved: { up: 0, down: 3 },
					breaksFrom: 6,
					failsNow: [{ case: "r4", before: "3/3", now: "0/3" }],
				},
			],
		},
	});
	expect(html).toContain("1 of 6 lost");
	expect(html).toMatch(
		/tone-plain" title="3 of 6 down; 6 down would breach it">3 of 6 down</,
	);
	expect(html).toMatch(/title="r4 3\/3 → 0\/3">1 fail now</);
});

test("a judge the person's labels do not back is named under its criterion, one they back is not", () => {
	const of = (judge: JudgeStanding) =>
		columnOf({ ...detailOf(true), judges: { tone: judge } });
	expect(of({ standing: "agrees", same: 26, of: 30 })).not.toContain(
		"xd-judge",
	);
	expect(of({ standing: "disagrees", same: 14, of: 30 })).toMatch(
		/title="its judge does not agree with you on 14 of 30 pairs">judge unreliable</,
	);
	expect(of({ standing: "unchecked" })).toMatch(
		/title="its judge is not checked against you yet">judge not checked</,
	);
});

test("a version's failed samples stand with the figures, their errors in the tooltip", () => {
	const detail = detailOf(true);
	const html = columnOf({
		...detail,
		comparison: {
			...detail.comparison,
			failures: [
				{ version: "v2", failed: 2, of: 30, why: ["TypeError", "TypeError"] },
			],
		},
	});
	expect(html).toMatch(/class="err-t" title="TypeError">v2 failed 2 of 30</);
	const short = columnOf({
		...detail,
		comparison: {
			...detail.comparison,
			missing: [{ who: "v2", cases: ["c1", "c2"], short: ["c3"], of: 9 }],
			tooLong: [{ version: "v2", replays: 24 }],
		},
	});
	expect(short).toContain(">v2: 24 replays ran too long<");
	expect(short).toMatch(
		/class="wait-t" title="c1\nc2\nc3">v2: 2 of 9 cases missing, 1 short of samples</,
	);
});

test("places: a comparison and its pair, a sample's run, the labs; a lab's bare name stays a lab", () => {
	const address = comparisonAddressOf(1, 3, "p2");
	expect(address).toBe("exp:1/compare:3/p2");
	expect(experimentsPlaceOf(address)).toEqual({
		screen: "comparison",
		experiment: 1,
		comparison: 3,
		pair: "p2",
	});
	expect(experimentsPlaceOf(wizardAddressOf(1, 2))).toEqual({
		screen: "wizard",
		experiment: 1,
		rubric: 2,
	});
	expect(experimentsPlaceOf("exp:1/c1/v2/3")).toEqual({
		screen: "sample",
		id: "exp:1/c1/v2/3",
	});
	expect(experimentsPlaceOf("scratch/c1/v2/1").screen).toBe("sample");
	expect(experimentsPlaceOf(LABS_ADDRESS)).toEqual({ screen: "labs" });
	expect(experimentsPlaceOf("tone-fix")).toEqual({
		screen: "lab",
		name: "tone-fix",
	});
	expect(experimentsPlaceOf("exp:2/calibration").screen).toBe("calibration");
	expect(isExperimentsAddress(address)).toBe(true);
	expect(isExperimentsAddress("tone-fix")).toBe(false);
	expect(isExperimentsAddress("")).toBe(false);
});

test("the split: ← widens the pair, → narrows it, within 30–65 %; a drag sets the share right of the line; reset and kept", () => {
	expect(pairWidthAfterKey(52, "ArrowLeft")).toBe(54);
	expect(pairWidthAfterKey(52, "ArrowRight")).toBe(50);
	expect(pairWidthAfterKey(65, "ArrowLeft")).toBe(65);
	expect(pairWidthAfterKey(30, "ArrowRight")).toBe(30);
	expect(pairWidthAfterKey(52, "Enter")).toBeUndefined();
	expect(pairWidthAtPointer({ left: 0, right: 1000 }, 600)).toBe(40);
	expect(pairWidthAtPointer({ left: 0, right: 1000 }, 100)).toBe(65);
	expect(pairWidthAtPointer({ left: 0, right: 1000 }, 900)).toBe(30);
	const kept = new Map<string, string>([[PAIR_WIDTH_KEY, "44"]]);
	expect(keptPairWidth({ getItem: (key) => kept.get(key) ?? null })).toBe(44);
	expect(keptPairWidth({ getItem: () => null })).toBe(PAIR_WIDTH_BEGIN);
	expect(keptPairWidth({ getItem: () => "99" })).toBe(65);
});

test("a comparison no judge was asked for says too few cases, with no tally and the threads it has", () => {
	const detail = detailOf(false);
	const html = columnOf({
		...detail,
		comparison: {
			...detail.comparison,
			files: [],
			verdicts: [
				{
					...tone(false),
					answered: { count: 0, of: 0 },
					standing: "too few cases",
					n: 2,
					cases: 9,
				},
			],
		},
		tallies: [{ reading: "tone", wtl: { wins: 0, ties: 0, losses: 0 } }],
	});
	expect(html).toContain(
		'title="no judge was asked: 9 cases from 2 threads: a verdict needs 6, record 4 more threads">too few cases<',
	);
	expect(html).not.toContain(">judged<");
	expect(html).toContain('judged items answered">–<');
});

test("what older rules read is no verdict of today: no green, no ▲, said in words on the head and its version", () => {
	const detail = detailOf(true);
	const [first] = detail.comparison.verdicts;
	const older = { ...(first as CriterionVerdict), olderRules: true as const };
	const html = columnOf({
		...detail,
		comparison: {
			...detail.comparison,
			olderRules: "a verdict from 5 cases, each counted alone",
			verdicts: [older],
		},
	});
	expect(html).toMatch(/>older rules<\/span>/);
	expect(html).toMatch(/tone-plain"[^>]*>was better</);
	expect(html).not.toContain("tone-ok");
	expect(html).not.toContain("xd-cd tone-ok");
	const standings = detail.standings.map((each) => ({
		...each,
		verdicts: each.verdicts.map(() => older),
	}));
	const versions = renderToStaticMarkup(
		<VersionsTab detail={{ ...detail, standings }} onComparison={() => {}} />,
	);
	expect(versions).not.toContain("▲");
	expect(versions).toContain("◦");
	expect(versions).toContain(">older rules<");
});

test("FIX8: one code a version: the older samples left out and a mixed draw said on the head; each side's commit in the pair view", () => {
	const detail = detailOf(true);
	const html = columnOf({
		...detail,
		comparison: {
			...detail.comparison,
			olderLeftOut: [{ version: "v2", commit: "4dce053", samples: 9 }],
			mixedCommits: [{ version: "v2", commits: ["4dce053", "6f20621"] }],
		},
	});
	expect(html).toContain("v2: 9 samples of an older commit (4dce053) left out");
	expect(html).toContain("v2 mixes commits 4dce053, 6f20621");
	const sampleOf = (version: string, commit: string) => ({
		id: `exp:1/c1/${version}/1`,
		case: "c1",
		version,
		commit,
		nodes: [{ node: "write", output: "hi" }],
		calls: [],
		cost: 0,
		cache: { read: 0, write: 0 },
		ms: 1,
		at: "2026-12-18T11:00:00.000Z",
	});
	const pair = renderToStaticMarkup(
		<PairView
			pair={{
				id: "p1",
				case: "c1",
				sources: {},
				a: sampleOf("original", "a41c9e2aaaa"),
				b: sampleOf("v2", "6f20621bbbb"),
				judgements: [],
			}}
			a="original"
			b="v2"
			node="write"
		/>,
	);
	expect(pair).toContain(">a41c9e2<");
	expect(pair).toContain(">6f20621<");
});

test("GUI-2, GUI-4: each side shows what the judges read, its raw output behind a toggle; its id and calls open its run; the case's input behind a fold", () => {
	const sampleOf = (version: string) => ({
		id: `exp:1/c1/${version}/1`,
		case: "c1",
		version,
		commit: "a41c9e2",
		nodes: [
			{
				node: "write",
				output: { messages: [{ type: "ai", content: "raw" }], extra: 1 },
			},
		],
		calls: [
			{
				node: "write",
				model: "claude-haiku-5-5",
				cost: 0,
				cache: { read: 0, write: 0 },
			},
		],
		cost: 0,
		cache: { read: 0, write: 0 },
		ms: 1,
		at: "2026-12-18T11:00:00.000Z",
	});
	const viewOf = (reader?: string) =>
		renderToStaticMarkup(
			<PairView
				pair={{
					id: "p1",
					case: "c1",
					sources: { topic: "what the node was given" },
					a: sampleOf("original"),
					b: sampleOf("v2"),
					read: {
						a: [{ readings: ["tone"], text: "the original as read" }],
						b: [{ readings: ["tone"], text: "v2 as read" }],
					},
					...(reader ? { reader } : {}),
					judgements: [],
				}}
				a="original"
				b="v2"
				node="write"
				onSample={() => {}}
			/>,
		);
	const html = viewOf();
	// read by the project's reader: its text open, the node's output folded
	expect(html).toMatch(/<details[^>]*data-testid="judges-read"/);
	const byReader = viewOf("threads");
	expect(byReader).toMatch(
		/data-testid="read-first".*the original as read.*<details[^>]*data-testid="node-output"/,
	);
	expect(byReader).not.toContain('data-testid="judges-read"');
	expect(html).toContain("the original as read");
	expect(html).toContain("v2 as read");
	expect(html).not.toContain("additional_kwargs");
	expect(html).not.toContain("&quot;extra&quot;");
	expect(html).toContain('data-testid="raw-output-toggle"');
	expect(html.match(/data-testid="sample-run-link"/g)).toHaveLength(2);
	expect(html.match(/data-testid="call-run-link"/g)).toHaveLength(2);
	expect(html).toMatch(/<details[^>]*data-testid="case-input"/);
	expect(html).toContain("what the node was given");
});

test("GP1 context: a call named by its label, else its node and number, never a class name; unchanged calls one folded line; each changed call +n −m; no subtitle", () => {
	const request = (text: string) => ({
		max_tokens: 256,
		messages: [{ role: "user", content: text }],
	});
	const call = (label: string | undefined, text: string) => ({
		node: "write",
		...(label ? { label } : {}),
		model: "claude-haiku-5-5",
		cost: 0,
		cache: { read: 0, write: 0 },
		request: request(text),
	});
	const side = (version: string, texts: string[]) => ({
		id: `exp:1/c1/${version}/1`,
		case: "c1",
		version,
		commit: "a41c9e2",
		nodes: [{ node: "write", output: "x" }],
		calls: texts.map((text, at) =>
			call(at === 0 ? "offer.settle" : "CachedChatAnthropic", text),
		),
		cost: 0,
		cache: { read: 0, write: 0 },
		ms: 1,
		at: "2026-12-18T11:00:00.000Z",
	});
	const html = renderToStaticMarkup(
		<PairView
			pair={{
				id: "p1",
				case: "c1",
				sources: {},
				a: side("original", ["one", "same", "same", "same"]),
				b: side("v4", ["two", "same", "same", "same"]),
				judgements: [],
			}}
			a="original"
			b="v4"
			node="write"
		/>,
	);
	expect(html).not.toContain("CachedChatAnthropic");
	expect(html).not.toContain("each call&#x27;s request");
	expect(html.match(/data-testid="ctx-changed-call"/g)).toHaveLength(1);
	expect(html).toContain("offer.settle");
	expect(html).toMatch(/\+1<\/span> <span class="d">−1/);
	expect(html).toContain("3 unchanged");
	expect(html).toContain("call 2, call 3, call 4");
	expect(html).toContain("1 of 4 calls changed");
});

test("GP1 GUI-5, GUI-7, GUI-12: the head's spend of its budget by the one money rule, one comparison said in the singular; a negative interval with a real minus and a clear range", () => {
	const detail = detailOf(true, {
		spent: 0.0032,
		mandate: { budget: 0.5, why: "a few rounds" },
	} as Partial<ExperimentState>);
	const html = columnOf(detail);
	expect(html).toContain("$0.0032</b> of $0.50");
	expect(html).toMatch(/<b>1<\/b> comparison</);
	const negative = {
		...tone(true),
		grader: "single" as const,
		winRate: undefined,
		difference: { value: -0.5, low: -0.78, high: -0.22 },
	};
	expect(figureWords(negative)).toEqual({
		figure: "−0.5",
		range: "−0.8 to −0.2",
	});
	expect(
		verdictRangeOf({
			criterion: "tone",
			grader: "single",
			standing: "worse",
			difference: { value: -0.5, low: -0.78, high: -0.22 },
		}),
	).toBe("−0.5 [−0.8, −0.2] · worse");
});

test("GP1 GUI-10: ↓ or j the next pair, ↑ or k the previous, none past either end", () => {
	const pairs = [{ id: "p1" }, { id: "p2" }, { id: "p3" }];
	expect(pairAfterKey("ArrowDown", pairs, "p1")).toBe("p2");
	expect(pairAfterKey("j", pairs, "p2")).toBe("p3");
	expect(pairAfterKey("k", pairs, "p2")).toBe("p1");
	expect(pairAfterKey("ArrowUp", pairs, "p1")).toBeUndefined();
	expect(pairAfterKey("j", pairs, "p3")).toBeUndefined();
	expect(pairAfterKey("x", pairs, "p1")).toBeUndefined();
});

test("GP1 GUI-19: a code diff's long lines wrap in the split, never cut", async () => {
	const css = await Bun.file(
		new URL("./comparison-detail.css", import.meta.url),
	).text();
	const rule =
		/\.xd-codediff pre > span,\s*\.xd-ctx pre > span \{([^}]*)\}/.exec(
			css,
		)?.[1];
	expect(rule).toContain("white-space: pre-wrap");
	expect(rule).toContain("overflow-wrap: anywhere");
});

test("GP1 GUI-8: a criterion not judged yet draws its bar without the shell's whole-screen `.empty` class", () => {
	const html = renderToStaticMarkup(
		<IntervalBar
			verdict={{ standing: "not judged yet", grader: "pairwise" } as never}
		/>,
	);
	expect(html).toBe('<span class="xd-cd unscaled"></span>');
});

test("GP1 GUI-18: a comparison that failed to read has a retry; one not there says the next step", () => {
	const failed = renderToStaticMarkup(
		<ComparisonEmpty comparison={3} problem="500 boom" onRetry={() => {}} />,
	);
	expect(failed).toContain('data-testid="comparison-problem"');
	expect(failed).toContain("try again");
	const missing = renderToStaticMarkup(
		<ComparisonEmpty
			comparison={3}
			problem="404 no comparison 3"
			onRetry={() => {}}
		/>,
	);
	expect(missing).toContain("No comparison compare:3");
	expect(missing).toContain("Ask your agent to compare two");
	expect(missing).not.toContain("try again");
});
