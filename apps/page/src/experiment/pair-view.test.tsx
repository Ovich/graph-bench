// The case panel: what was asked, both outputs, the judges' words a line a question; under them, on demand, what the judges
// read, the calls, what each was sent on one side and the other, the case's input.
import { expect, test } from "bun:test";
import type {
	PairDetail,
	PairJudgement,
	PairReadingSummary,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { pairAnswerOf } from "./pair-answer";
import { answersOf, PairView } from "./pair-view";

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

test("what was asked and both outputs, each with its run and its commit; no id, nothing of the judges' order", () => {
	const html = viewOf(pairOf());
	const shown = shownIn(html);
	expect(shown).toContain("Where is my order?");
	expect(shown).toContain("original said");
	expect(shown).toContain("v4 said");
	expect(html).toContain('title="Commit a41c9e2"');
	expect(html).toContain('title="Commit 6f20621"');
	expect(html.match(/data-testid="sample-run-link"/g)).toHaveLength(2);
	for (const gone of ["exp:1/c1", "2 orders", "stable", "pair p1"])
		expect(html).not.toContain(gone);
});

test("a question's answers in one line, as the cases list has them: who was picked, marked when the two ways round differ, each side's grade; the reasons in names", () => {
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
		["says when", "v4", "b", false],
		["kind", "original", "a", true],
	]);
	expect(answers[1]?.reasons).toEqual([
		{ of: "v4 shown first", why: "the day comes sooner in v4" },
		{ of: "original shown first", why: "the day comes sooner in v4" },
	]);
	expect(answers[2]?.title).toBe(
		"kind: judgments disagreed: original and a tie. Not reliable.",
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
	// in the order of the results, a reason said twice said once
	expect(shownIn(html).replaceAll(/\s+/g, " ")).toContain(
		"Criterion Picked Why kind original original is warmer facts 5 → 5 fine",
	);
});

test("two outputs alike, or one that failed, need no judge: the pick says why on its tooltip", () => {
	const settled = { ...pick("kind", 0.5, "a", ""), settled: true as const };
	expect(
		answersOf([picksOf("kind", 0.5)], [settled], "original", "v4")[0],
	).toMatchObject({
		words: "tie",
		title: "The two outputs are identical: no judge was asked.",
	});
	const failed = { ...pick("kind", 1, "a", ""), failed: true as const };
	expect(
		answersOf([picksOf("kind", 0)], [failed], "original", "v4")[0],
	).toMatchObject({
		words: "original",
		title: "v4 failed: counted as the worst answer.",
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
			/data-component="ReplayChain"[^>]*>(.*?)<\/ol>/.exec(view) ?? [];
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
			"The step the versions change. No question is asked here.",
		],
		[
			"send",
			"true",
			"",
			"A step the replay ran through. No question is asked here.",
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
	).toEqual(["send", "true", "judged", "The step the questions are asked on."]);
	const improved = viewOf(ran, undefined, { final, step: "write" });
	expect(shownIn(improved)).toContain("v4 said");
	expect(shownIn(improved)).not.toContain("v4 sent");
	// one replayed before the final step was asked for has the one step it ran
	const before = viewOf(pairOf(), undefined, { final, step: "send" });
	expect(shownIn(before)).toContain("v4 said");
	expect(before).not.toContain("ReplayChain");
});

test("the replay's steps read in the order it ran them, a step only one side ran in its place between the others", () => {
	const chainOf = (view: string) =>
		/data-component="ReplayChain"[^>]*>(.*?)<\/ol>/.exec(view)?.[1] ?? "";
	const stepsIn = (view: string) =>
		[...chainOf(view).matchAll(/<li[^>]*><button[^>]*>(\w+)/g)].map(
			([, step]) => step,
		);
	const through = (version: string, steps: string[]) => ({
		...sampleOf(version),
		nodes: steps.map((node) => ({ node, output: { ran: node } })),
	});
	const html = viewOf(
		pairOf({
			a: through("original", ["write", "send"]),
			b: through("v4", ["write", "sign", "send", "log"]),
		}),
	);
	expect(stepsIn(html)).toEqual(["write", "sign", "send", "log"]);
	// one step to the next: a list in order, each step an item holding its button
	expect(html).toContain('<ol class="xp-chain"');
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
	expect(html).toContain("1 of 4 calls");
	expect(html).toMatch(/>\+1<\/span><span class="xp-err">−1</);
	expect(html).toContain("3 unchanged");
	expect(html).toContain("call 2, call 3, call 4");
});

test("what judges picked, said as a reader says it: in both judgments, the two disagreeing, or answered on each side", () => {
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
	expect(told(1)).toBe("kind: Judges preferred v6 in both judgments.");
	expect(told(0.5)).toBe("kind: Judges called it a tie in both judgments.");
	expect(told(0.5, true)).toBe(
		"kind: judgments disagreed: original and v6. Not reliable.",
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
	).toBe("kind: judgments disagreed: v6 and a tie. Not reliable.");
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

test("an answer short, where cells are narrow: a pick by its mark, an answer by the second side's change in its own points", () => {
	const short = (reading: Parameters<typeof pairAnswerOf>[0]) =>
		pairAnswerOf(reading, "original", "v6").short;
	expect(
		[1, 0, 0.5].map((bShare) =>
			short({ reading: "kind", grader: "pairwise", bShare }),
		),
	).toEqual(["▲", "▼", "="]);
	expect(
		short({ reading: "rows", grader: "programmatic", a: 0.75, b: 0.9 }),
	).toBe("+15");
	expect(short({ reading: "facts", grader: "single", a: 5, b: 4 })).toBe("−1");
	expect(short({ reading: "facts", grader: "single", a: 5 })).toBe("–");
});
