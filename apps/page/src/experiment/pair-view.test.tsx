// The case panel: both outputs, the judges' words a line a question; under them, on demand, what the judges
// read, the calls, what each was sent on one side and the other, the case's input.
import { expect, spyOn, test } from "bun:test";
import type {
	PairDetail,
	PairJudgement,
	PairReadingSummary,
	ReadableText,
	RubricCriterion,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { fitted } from "../lib/data-grid/fitted";
import * as Explained from "../lib/explained";
import { contextChangeOf } from "./code-diff";
import { pairAnswerOf } from "./pair-answer";
import {
	answerColumnsOf,
	answersOf,
	copiedChanges,
	PairView,
} from "./pair-view";

const request = (text: string) => ({
	max_tokens: 256,
	messages: [{ role: "user", content: text }],
});

const sampleOf = (version: string, sent: string[] = ["one"]) => ({
	id: `exp:1/c1/${version}/1`,
	case: "c1",
	version,
	commit: version === "v4" ? "6f20621bbbb" : "a41c9e2aaaa",
	nodes: [
		{
			node: "write",
			output: { messages: [{ type: "ai", content: `${version} said` }] },
		},
	],
	calls: sent.map((text, at) => ({
		node: "write",
		label: at === 0 ? "offer.settle" : "CachedChatAnthropic",
		model: "claude-haiku-5-5",
		cost: 0.001,
		cache: { read: 0, write: 0 },
		request: request(text),
	})),
	cost: 0.001,
	cache: { read: 0, write: 0 },
	ms: 1200,
	at: "2026-12-18T11:00:00.000Z",
});

const pairOf = (more: Partial<PairDetail> = {}): PairDetail => ({
	id: "p1",
	case: "c1",
	sources: { messages: [{ type: "human", content: "Where is my order?" }] },
	a: sampleOf("original"),
	b: sampleOf("v4"),
	judgements: [],
	...more,
});

const viewOf = (
	pair: PairDetail,
	readings?: PairReadingSummary[],
	more: Partial<Parameters<typeof PairView>[0]> = {},
) =>
	renderToStaticMarkup(
		<PairView
			pair={pair}
			a="original"
			b="v4"
			node="write"
			readings={readings}
			isAsked={readings !== undefined}
			onSample={() => {}}
			{...more}
		/>,
	);

/** What is in sight before anything is unfolded. */
const shownIn = (html: string) =>
	html.replace(/<details[\s\S]*<\/details>/, "").replace(/<[^>]*>/g, " ");

const pick = (
	reading: string,
	value: number,
	shownFirst: "a" | "b",
	why: string,
): PairJudgement => ({
	reading,
	grader: "pairwise",
	side: "pair",
	value,
	shownFirst,
	why,
});
const graded = (
	reading: string,
	side: "a" | "b",
	value: number,
	why?: string,
): PairJudgement => ({
	reading,
	grader: "single",
	side,
	value,
	...(why ? { why } : {}),
});

const gradesOf = (reading: string, a: number, b: number) =>
	({ reading, grader: "single", a, b }) as const;
const picksOf = (reading: string, bShare: number, ordersDisagree = false) =>
	({
		reading,
		grader: "pairwise",
		bShare,
		...(ordersDisagree ? { ordersDisagree } : {}),
	}) as const;

test("the judges' own words: a row's first under what its A and B were, no version's name put into them", () => {
	const answers = answersOf(
		[picksOf("says when", 1)],
		[
			pick("says when", 0, "a", "A short line hides the day; B says it"),
			pick("says when", 1, "b", "A says the day"),
		],
		"original",
		"v4",
	);
	const [answer] = answers;
	const why = answerColumnsOf([picksOf("says when", 1)], "original", "v4", 600)
		.find(({ key }) => key === "reasoning")
		?.cell(answer as (typeof answers)[number]);
	const html = renderToStaticMarkup(why);
	expect(html).toContain(
		"A = original, B = v4</span>A short line hides the day",
	);
	expect(html).not.toContain("A says the day");
});

test("both outputs, each with its run and its commit; no id, nothing of the judges' order", () => {
	const html = viewOf(pairOf());
	const shown = shownIn(html);
	// what was asked stands once over the pair, under the case's head (case-recorded.tsx)
	expect(shown).not.toContain("Where is my order?");
	expect(shown).toContain("original said");
	expect(shown).toContain("v4 said");
	expect(html).toContain('title="Commit a41c9e2"');
	expect(html).toContain('title="Commit 6f20621"');
	expect(html.match(/data-testid="sample-run-link"/g)).toHaveLength(2);
	for (const gone of ["exp:1/c1", "2 orders", "stable", "pair p1"])
		expect(html).not.toContain(gone);
});

test("a question's answers in one line, as the cases list has them: who was picked, marked when the two ways round differ, each side's grade; each judge's own words, with what A and B were for it", () => {
	const answers = answersOf(
		[
			gradesOf("facts", 5, 2),
			picksOf("says when", 1),
			picksOf("kind", 0.25, true),
		],
		[
			graded("facts", "b", 2, "a discount"),
			graded("facts", "a", 5, "only the shop's"),
			pick("says when", 0, "b", "the day comes sooner in A"),
			pick("says when", 0, "a", "the day comes sooner in B"),
			pick("kind", 1, "a", "A is warmer"),
			pick("kind", 0.5, "b", "as kind"),
		],
		"original",
		"v4",
	);
	expect(
		answers.map(({ reading, words, lean, isSplit }) => [
			reading,
			words,
			lean,
			isSplit,
		]),
	).toEqual([
		["facts", "5 → 2", "a", false],
		["says when", "better", "b", false],
		["kind", "worse", "a", true],
	]);
	expect(answers[1]?.reasons).toEqual([
		{
			of: "A = v4, B = original",
			why: "the day comes sooner in A",
			isOfTwo: true,
		},
		{
			of: "A = original, B = v4",
			why: "the day comes sooner in B",
			isOfTwo: true,
		},
	]);
	expect(answers[2]?.title).toBe(
		"kind: judges disagree: original better and same. Not reliable.",
	);
	const html = viewOf(
		pairOf({
			judgements: [
				graded("facts", "a", 5, "fine"),
				graded("facts", "b", 5, "fine"),
				pick("kind", 1, "a", "A is warmer"),
			],
		}),
		[picksOf("kind", 0.25, true), gradesOf("facts", 5, 5)],
	);
	expect(html).toContain('class="xp-err xp-split"');
	// in the order of the results, the first judge's words alone, a grade's reason said twice said once
	expect(shownIn(html).replaceAll(/\s+/g, " ")).toContain(
		"Criterion Judged Reasoning kind worse A = original, B = v4 A is warmer facts 5 → 5 fine",
	);
});

test("a check says what it found, each side named: nobody reasoned", () => {
	const counted = (side: "a" | "b", value: number, why: string) => ({
		reading: "length",
		grader: "programmatic" as const,
		side,
		value,
		why,
	});
	const html = viewOf(
		pairOf({
			judgements: [
				counted("a", 1, "6 words, 2-12 asked"),
				counted("b", 0, "14 words, 2-12 asked"),
			],
		}),
		[{ reading: "length", grader: "programmatic", a: 1, b: 0 }],
	);
	expect(shownIn(html).replaceAll(/\s+/g, " ")).toContain(
		"Check Result Found length ✓ → ✕ original 6 words, 2-12 asked v4 14 words, 2-12 asked",
	);
});

/** The judges' words in a pane so wide: its columns' widths and what each line's pick writes, with what is natural to them. */
const judgesIn = (
	pane: number,
	readings: readonly PairReadingSummary[],
	/** What the picks written take, in one line. */
	picked: number,
	judgements: readonly PairJudgement[] = [],
) => {
	const columns = answerColumnsOf(readings, "original", "v1", pane);
	const natural = [166, picked, 640].map((width, at) =>
		Math.max(width, columns[at]?.room ?? 0),
	);
	return {
		widths: fitted(columns, natural, [[80, 60, 50]], pane),
		picks: answersOf(readings, judgements, "original", "v1").map((answer) =>
			renderToStaticMarkup(columns[1]?.cell(answer)),
		),
	};
};
const ARRIVES = "says-when-it-arrives";
const waiting = (grader: "pairwise" | "single") => ({
	reading: ARRIVES,
	grader,
	pending: true as const,
});
const bothPick = (value: number) => [
	pick(ARRIVES, value, "a", "why"),
	pick(ARRIVES, value, "b", "why"),
];

test("F14: with room, a pick and `same answer twice` stand on one line, their column as wide before the first answer as after", () => {
	const before = judgesIn(684, [waiting("pairwise")], 60);
	const v1 = judgesIn(684, [picksOf(ARRIVES, 1)], 180, bothPick(1));
	const original = judgesIn(684, [picksOf(ARRIVES, 0)], 223, bothPick(0));
	expect(before.widths).toEqual([166, 227, 291]);
	expect(v1.widths).toEqual(before.widths);
	expect(original.widths).toEqual(before.widths);
	expect(v1.picks[0]).toContain(" · same answer twice");
	expect(v1.picks[0]).not.toContain("picked-line");
});

test("F14: in a narrow pane `same answer twice` goes under the pick, both lines and the width held from before the first answer", () => {
	const linesOf = (html = "") => html.match(/class="picked-line/g)?.length;
	const before = judgesIn(511, [waiting("pairwise")], 60);
	const after = judgesIn(511, [picksOf(ARRIVES, 0)], 158, bothPick(0));
	expect(before.widths).toEqual([166, 158, 187]);
	expect(after.widths).toEqual(before.widths);
	expect(linesOf(before.picks[0])).toBe(2);
	expect(linesOf(after.picks[0])).toBe(2);
	expect(after.picks[0]).toMatch(/original.*picked-line.*>same answer twice</);
	// the two judgments disagreed: nothing to say under it, its line held
	const split = judgesIn(511, [picksOf(ARRIVES, 0.25, true)], 80);
	expect(linesOf(split.picks[0])).toBe(2);
	expect(split.picks[0]).not.toContain("agree<");
	// a grade is never said to agree: one line, no more room than the longest of them
	const graded = judgesIn(511, [waiting("single")], 60);
	expect(graded.widths).toEqual([166, 101, 244]);
	expect(linesOf(graded.picks[0])).toBeUndefined();
});

test("two outputs alike, or one that failed, need no judge: the pick says why on its tooltip", () => {
	const settled = { ...pick("kind", 0.5, "a", ""), settled: true as const };
	expect(
		answersOf([picksOf("kind", 0.5)], [settled], "original", "v4")[0],
	).toMatchObject({
		words: "same",
		title: "The two outputs are identical: no judge was asked.",
	});
	const failed = { ...pick("kind", 1, "a", ""), failed: true as const };
	expect(
		answersOf([picksOf("kind", 0)], [failed], "original", "v4")[0],
	).toMatchObject({
		words: "worse",
		title: "v4 failed: counted as the worst there is.",
	});
});

/** A replay that ran on to the step finally seen, through one between. */
const ranOn = (version: string) => ({
	...sampleOf(version),
	through: "send",
	nodes: [
		...sampleOf(version).nodes,
		{ node: "sign", output: { signed: true } },
		{
			node: "send",
			output: { messages: [{ type: "ai", content: `${version} sent` }] },
		},
	],
});

test("a replay that runs on to the final step shows what is finally seen; the step improved is one press away, no other", () => {
	const ran = pairOf({ a: ranOn("original"), b: ranOn("v4") });
	const final = { step: "send", readings: ["answers"] };
	const html = viewOf(ran, undefined, { final });
	expect(shownIn(html)).toContain("v4 sent");
	expect(shownIn(html)).not.toContain("v4 said");
	const pressed = (view: string) => {
		const [, steps = ""] =
			/data-component="ReplayChain">(.*?)<\/div>/.exec(view) ?? [];
		return [
			...steps.matchAll(
				/aria-pressed="(\w+)" title="([^"]*)">(\w+)(?:<span[^>]*> · ([^<]*))?/g,
			),
		].map(([, is, title, step, words = ""]) => [step, is, words, title]);
	};
	// which is which, said on each: no question is asked on the step worked on here
	expect(pressed(html)).toEqual([
		[
			"write",
			"false",
			"worked on",
			"The step the versions change. Nothing is judged here.",
		],
		[
			"send",
			"true",
			"",
			"A step the replay ran through. Nothing is judged here.",
		],
	]);
	const asked = new Map([
		[
			"answers",
			{
				name: "answers",
				asks: "",
				grader: "pairwise" as const,
				nodes: ["send"],
			},
		],
	]);
	expect(
		pressed(viewOf(ran, undefined, { final, questions: asked }))[1],
	).toEqual(["send", "true", "judged", "The step that is judged."]);
	const improved = viewOf(ran, undefined, { final, step: "write" });
	expect(shownIn(improved)).toContain("v4 said");
	expect(shownIn(improved)).not.toContain("v4 sent");
	// one replayed before the final step was asked for has the one step it ran
	const before = viewOf(pairOf(), undefined, { final, step: "send" });
	expect(shownIn(before)).toContain("v4 said");
	expect(before).not.toContain("ReplayChain");
});

test("on one side the final step never ran: said there, the other's output beside it; on neither, the step improved", () => {
	const final = { step: "send", readings: [] };
	const ended = { ...sampleOf("v4"), through: "send" };
	const one = viewOf(pairOf({ a: ranOn("original"), b: ended }), undefined, {
		final,
	});
	expect(shownIn(one)).toContain("original sent");
	expect(shownIn(one)).toContain("send did not run on this side.");
	const none = viewOf(
		pairOf({ a: { ...sampleOf("original"), through: "send" }, b: ended }),
		undefined,
		{ final },
	);
	expect(shownIn(none)).toContain("v4 said");
	expect(none).toContain(">send</button>");
});

test("the project's reader made both steps' texts: each step shows what its own questions read", () => {
	const lines = (version: string) => [
		{ readings: ["answers"], text: `${version} as sent` },
		{ readings: ["tone"], text: `${version} as written` },
	];
	const ran = pairOf({
		a: ranOn("original"),
		b: ranOn("v4"),
		reader: "threads",
		finalReader: "sent",
		read: { a: lines("original"), b: lines("v4") },
	});
	const final = { step: "send", readings: ["answers"] };
	expect(shownIn(viewOf(ran, undefined, { final }))).toContain("v4 as sent");
	expect(shownIn(viewOf(ran, undefined, { final }))).not.toContain(
		"v4 as written",
	);
	expect(shownIn(viewOf(ran, undefined, { final, step: "write" }))).toContain(
		"v4 as written",
	);
	// a reader of the one step says nothing of the other
	const own = viewOf({ ...ran, finalReader: undefined }, undefined, { final });
	expect(shownIn(own)).toContain("v4 sent");
	expect(shownIn(own)).not.toContain("v4 as sent");
});

test("GUI-2: what the judges read stands behind a fold; made by the project's reader it stands first, the output behind it", () => {
	const read = {
		a: [{ readings: ["tone"], text: "the original as read" }],
		b: [{ readings: ["tone"], text: "v4 as read" }],
	};
	const plain = viewOf(pairOf({ read }));
	expect(shownIn(plain)).not.toContain("v4 as read");
	expect(plain).toMatch(/<details[^>]*judges-read.*v4 as read/);
	const byReader = viewOf(pairOf({ read, reader: "threads" }));
	expect(shownIn(byReader)).toContain("v4 as read");
	expect(shownIn(byReader)).not.toContain("v4 said");
	expect(byReader).toMatch(/<details[^>]*node-output.*v4 said/);
	expect(byReader).not.toContain('data-testid="judges-read"');
});

test("F19: a replay no judge read stands through the project's reader too; one the reader fails on says why over its output", () => {
	const unjudged = viewOf(
		pairOf({
			reader: "threads",
			read: {
				a: [{ readings: ["tone"], text: "the original as a person reads it" }],
				b: [
					{
						readings: ["tone"],
						leftOut: "reader threads throws: no such field",
					},
				],
			},
		}),
	);
	expect(shownIn(unjudged)).toContain("the original as a person reads it");
	expect(shownIn(unjudged)).not.toContain("original said");
	expect(shownIn(unjudged)).toContain("reader threads throws: no such field");
	expect(shownIn(unjudged)).toContain("v4 said");
});

const NOTE = "# Parcel 4471\n\nOut until **18:00**.";
const readerOf = (name: string, reader?: string): [string, RubricCriterion] => [
	name,
	{
		name,
		asks: "Which?",
		grader: "pairwise",
		nodes: ["write"],
		...(reader ? { reader } : {}),
	},
];
const readOn = (...a: ReadableText[]) => ({ a, b: [] });

test("a text a reader made stands under its type's badge and the reader's name, drawn by its type; the output as it is has none", () => {
	const questions = new Map([
		readerOf("note", "./readers/delivery-note.mjs"),
		readerOf("status", "./readers/parcel-status.mjs"),
		readerOf("tone", "message"),
		readerOf("own"),
	]);
	const html = viewOf(
		pairOf({
			reader: "./readers/delivery-note.mjs",
			read: readOn(
				{ readings: ["note"], text: NOTE, form: "markdown" },
				{ readings: ["status"], text: '{\n  "at": "depot"\n}', form: "json" },
				{ readings: ["tone"], text: NOTE },
				{ readings: ["own"], text: "as it is" },
			),
		}),
		undefined,
		{ questions },
	);
	const [, note = "", status = "", tone = "", own = ""] = html.split(
		/<span class="xp-faint">(?:note|status|tone|own)<\/span>/,
	);
	const badgeOf = (part: string) =>
		/<button class="term xp-tag"[^>]*>(\w+)<\/button><span[^>]*>([^<]+)</
			.exec(part)
			?.slice(1);
	expect([note, status, tone].map(badgeOf)).toEqual([
		["Markdown", "delivery-note"],
		["JSON", "parcel-status"],
		["Text", "message"],
	]);
	expect(note).toContain("<h1>Parcel 4471</h1>");
	expect(status).toContain('data-testid="json-viewer"');
	// one that looks like Markdown and doesn't say so is the text it is
	expect(tone).toContain(`<pre class="xd-output">${NOTE}</pre>`);
	expect(own).toMatch(/^<pre class="xd-output">as it is<\/pre>/);
});

test("the badge's tip names the step its reader was given, over the output and in the fold of what the judges read; no step where the replay ran several", () => {
	const explained = spyOn(Explained, "Explained");
	const tipsIn = (pair: PairDetail, step: string) => {
		explained.mockClear();
		viewOf(pair, undefined, {
			questions: new Map([readerOf("note", "delivery-note")]),
			step,
		});
		return explained.mock.calls.flatMap(([{ says }]) => {
			const tip = renderToStaticMarkup(says);
			return tip.includes('data-component="ReaderTip"')
				? [tip.replace(/<[^>]*>/g, "").replaceAll("&#x27;", "'")]
				: [];
		});
	};
	const read = readOn({ readings: ["note"], text: NOTE, form: "markdown" });
	const ofReader = "delivery-note, a reader file in your project";
	const [own = "", ...more] = tipsIn(
		pairOf({ reader: "delivery-note", read }),
		"write",
	);
	expect(more).toEqual([]);
	expect(own).toContain(`This comes from what write gave. ${ofReader}`);
	expect(own).toContain("here, Markdown. The judges read the same content.");
	expect(own).toEndWith("The full output is below, under write's output.");

	const ranOn = (version: string) => ({
		...sampleOf(version),
		nodes: ["write", "send"].map((node) => ({ node, output: "sent" })),
	});
	const longer = pairOf({
		a: ranOn("original"),
		b: ranOn("v4"),
		reader: "delivery-note",
		read,
	});
	const ofAny = `This comes from what your workflow gave. ${ofReader}`;
	const [over = ""] = tipsIn(longer, "write");
	expect(over).toContain(ofAny);
	expect(over).toEndWith(
		"The full output of write is below, under write's output.",
	);
	const [inFold = ""] = tipsIn(longer, "send");
	expect(inFold).toContain(ofAny);
	expect(inFold).toEndWith("The full output of send is above.");
	explained.mockRestore();
});

test("one text two questions read, one of them through a reader, is that reader's; a side it leaves out has no badge", () => {
	const questions = new Map([readerOf("own"), readerOf("tone", "message")]);
	const html = viewOf(
		pairOf({
			reader: "message",
			read: {
				a: [{ readings: ["own", "tone"], text: "as read" }],
				b: [{ readings: ["tone"], leftOut: "nothing to read" }],
			},
		}),
		undefined,
		{ questions },
	);
	expect(html.match(/data-component="ReadBy"/g)).toHaveLength(1);
	expect(shownIn(html)).toContain("nothing to read");
});

test("a fold's two columns are named over them, the original's and the version's: no order to know by heart (F43)", () => {
	const read = {
		a: [{ readings: ["tone"], text: "the original as read" }],
		b: [{ readings: ["tone"], text: "v4 as read" }],
	};
	const namesIn = (html: string) =>
		[...html.matchAll(/<div class="fold-side"><code>([^<]+)</g)].map(
			([, name]) => name,
		);
	const both = ["original", "v4"];
	expect(namesIn(viewOf(pairOf({ read })))).toEqual([...both, ...both]);
	expect(namesIn(viewOf(pairOf({ read, reader: "threads" })))).toEqual([
		...both,
		...both,
	]);
});

test("the calls a fold away: the path, each call's cost and what it was sent, in its run; the case's input another", () => {
	const html = viewOf(pairOf());
	expect(html).toContain("Model calls");
	expect(html).toContain("original $0.0010 · v4 $0.0010");
	expect(html).toContain("1 call · haiku-5-5 · 1.2 s");
	expect(html.match(/data-testid="call-run-link"/g)).toHaveLength(2);
	expect(html).toMatch(/<details[^>]*data-testid="case-input"/);
	expect(html).toContain('data-testid="raw-output-toggle"');
});

test("GP1 context: a call named by its label, never a class name; only those changed shown, the rest one line", () => {
	const html = viewOf(
		pairOf({
			a: sampleOf("original", ["one", "same", "same", "same"]),
			b: sampleOf("v4", ["two", "same", "same", "same"]),
		}),
	);
	expect(html).not.toContain("CachedChatAnthropic");
	expect(html.match(/data-testid="ctx-changed-call"/g)).toHaveLength(1);
	expect(html).toContain("1 of 4 calls changed");
	expect(html).toMatch(/>\+1<\/span><span class="xp-err">−1</);
	expect(html).toContain("3 unchanged");
	expect(html).toContain("call 2, call 3, call 4");
});

test("copy all gives every call's change whole, the lines the page folds too; offered only when a request changed", () => {
	const before = ["one", "k1", "k2", "k3", "k4", "k5"].join("\n");
	const [call] = sampleOf("original", ["x"]).calls;
	if (!call) throw new Error("no call");
	const change = contextChangeOf(before, before.replace("one", "two"));
	expect(change.lines.some((line) => "fold" in line)).toBe(true);
	expect(
		copiedChanges(
			["original", "v4"],
			[
				{
					step: "write",
					both: [
						{
							at: 0,
							call: { ...call, label: "draft" },
							change,
							isRecorded: true,
						},
						{
							at: 1,
							call: { ...call, label: undefined },
							change: contextChangeOf("a", "a"),
							isRecorded: true,
						},
					],
					lone: [
						{ at: 2, call: { ...call, label: undefined }, only: "only in v4" },
					],
				},
			],
		),
	).toBe(
		[
			"Sent: original (-) vs v4 (+)",
			"## write · draft · +1 -1\n- one\n+ two\n  k1\n  k2\n  k3\n  k4\n  k5",
			"## write · call 2 · unchanged",
			"## write · call 3 · only in v4",
		].join("\n\n"),
	);
	const withCalls = (b: string) =>
		viewOf(
			pairOf({ a: sampleOf("original", ["one"]), b: sampleOf("v4", [b]) }),
		);
	expect(withCalls("two")).toContain(">copy all</button>");
	expect(withCalls("one")).not.toContain("copy all");
});

test("a prompt of several lines is compared line by line, however long: the one that changed alone, never the whole prompt escaped", () => {
	const lines = Array.from({ length: 3000 }, (_, at) => `line ${at}`);
	const sent = (word: string) =>
		request([...lines, `say "${word}"`, "C:\\new", ...lines].join("\n"));
	const { whole, added, removed } = contextChangeOf(sent("old"), sent("new"));
	expect([added, removed]).toEqual([1, 1]);
	expect(whole.filter(({ sign }) => sign !== " ")).toEqual([
		{ sign: "-", text: 'say "old"' },
		{ sign: "+", text: 'say "new"' },
	]);
	expect(whole.some(({ text }) => text === "C:\\new")).toBe(true);
});

test("F44: calls stand beside their own step's, the nth beside the nth: a step taken out changes no prompt after it; one that a side alone has is said so, counted apart", () => {
	const sent = (side: string, calls: [node: string, says: string][]) => {
		const sample = sampleOf(
			side,
			calls.map(([, says]) => says),
		);
		return {
			...sample,
			calls: sample.calls.map((call, at) => ({
				...call,
				node: calls[at]?.[0] ?? "",
			})),
		};
	};
	const foldOf = (
		a: [node: string, says: string][],
		b: [node: string, says: string][],
	) =>
		(
			/<details[^>]*data-component="ContextDiff".*$/.exec(
				viewOf(pairOf({ a: sent("original", a), b: sent("v4", b) })),
			)?.[0] ?? ""
		)
			.split("Case input")[0]
			?.replace(/<[^>]*>/g, " ")
			.replace(/\s+/g, " ")
			.trim();
	expect(
		foldOf(
			[
				["read", "one"],
				["check", "two"],
				["write", "three"],
			],
			[
				["read", "one"],
				["write", "three"],
			],
		),
	).toBe(
		"Sent: original vs v4 0 of 2 calls changed · 1 only in the original read 1 unchanged check call 2 only in the original write 1 unchanged",
	);
	expect(
		foldOf(
			[
				["read", "one"],
				["write", "three"],
			],
			[
				["read", "one"],
				["read", "again"],
				["write", "three"],
			],
		),
	).toBe(
		"Sent: original vs v4 0 of 2 calls changed · 1 only in v4 read call 2 only in v4 1 unchanged write 1 unchanged",
	);
});

test("what judges picked, said as a reader says it: both times, the two disagreeing, or answered on each side", () => {
	const told = (bShare: number, ordersDisagree?: true) =>
		pairAnswerOf(
			{
				reading: "kind",
				grader: "pairwise",
				bShare,
				...(ordersDisagree ? { ordersDisagree } : {}),
			},
			"original",
			"v6",
		).title;
	expect(told(1)).toBe("kind: Judges found v6 better, both times.");
	expect(told(0.5)).toBe("kind: Judges found the two the same, both times.");
	expect(told(0.5, true)).toBe(
		"kind: judges disagree: original better and v6 better. Not reliable.",
	);
	// T146: the two picks as the CLI names them, which order said which left out
	expect(
		pairAnswerOf(
			{
				reading: "kind",
				grader: "pairwise",
				bShare: 0.75,
				ordersDisagree: true,
				orders: { bFirst: 1, bSecond: 0.5 },
			},
			"original",
			"v6",
		).title,
	).toBe("kind: judges disagree: v6 better and same. Not reliable.");
	const on = (grader: "programmatic" | "yes or no", a: number, b: number) =>
		pairAnswerOf(
			{ reading: "rows of 30 words", grader, a, b },
			"original",
			"v6",
		).title;
	expect(on("programmatic", 0.85, 0.86)).toBe(
		"rows-of-30-words: 85 % passed in original, 86 % in v6.",
	);
	expect(on("programmatic", 1, 0)).toBe(
		"rows-of-30-words: passed in original, failed in v6.",
	);
	expect(on("yes or no", 1, 0)).toBe(
		"rows-of-30-words: Judges answered yes for original, no for v6.",
	);
});

test("a side gone from the records, and one whose replay failed, are said in its place", () => {
	const gone = viewOf(pairOf({ a: undefined }), [picksOf("kind", 1)]);
	expect(shownIn(gone)).toContain("This replay is gone from the records.");
	// before any judge, one missing is one still to come
	expect(shownIn(viewOf(pairOf({ a: undefined })))).toContain(
		"Not replayed yet.",
	);
	const failed = viewOf(
		pairOf({ b: { ...sampleOf("v4"), nodes: [], failed: "TypeError" } }),
	);
	expect(shownIn(failed)).toContain("failed · TypeError");
});

test("GP1 GUI-19: a diff's long lines wrap, never cut", async () => {
	const css = await Bun.file(
		new URL("./experiment-page.css", import.meta.url),
	).text();
	const rule =
		/\.xp :is\(\.xp-code, \.calls-path\) pre > span \{([^}]*)\}/.exec(css)?.[1];
	expect(rule).toContain("white-space: pre-wrap");
	expect(rule).toContain("overflow-wrap: anywhere");
});
