// Copied from input (exp-reading-2#1250): verbatim spans of at least 8 words, named by the first block holding them;
// text blocks decoded from their JSON literal, other blocks ignored; shown under --answers with a try's asks.
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import {
	answerTextsOf,
	copiedSpansOf,
	inputTextsOf,
	inputWindowsOf,
	linesKeptOf,
} from "./copied-spans";
import { labShownFor } from "./lab-show";
import { spansOfBody } from "./reading/captured-body-spans";
import { LAB_DIR } from "./reading/consts";
import type { SpannedBody } from "./reading/request-body";

const DRAFT =
	'Built the "platform" team\nfrom zero to twelve engineers across three countries';
const SECTION = "one two three four five six seven eight nine ten";

/** A body holding a system text block, a user text block and a tool_use block, with their spans. */
function bodyOf(): SpannedBody {
	const system = JSON.stringify(SECTION);
	const user = JSON.stringify(DRAFT);
	const tool = JSON.stringify({
		type: "tool_use",
		id: "t",
		name: "x",
		input: { note: SECTION.replace("one", "uno") },
	});
	const text = `{"system":[{"type":"text","text":${system}}],"messages":[{"role":"user","content":[{"type":"text","text":${user}},${tool}]}]}`;
	const at = (literal: string) =>
		Buffer.byteLength(text.slice(0, text.indexOf(literal)));
	const span = (
		address: string,
		role: "system" | "user",
		type: string,
		literal: string,
	) => ({
		address,
		role,
		type,
		start: at(literal),
		end: at(literal) + Buffer.byteLength(literal),
		wasString: false,
	});
	return {
		body: Buffer.from(text),
		spans: [
			span("system[0]", "system", "text", system),
			span("messages[0].content[0]", "user", "text", user),
			span("messages[0].content[1]", "user", "tool_use", tool),
		],
	};
}

test("an 8-word span is found in its decoded block, 7 words are not, overlapping windows merge", () => {
	const windows = inputWindowsOf(bodyOf());
	const found = copiedSpansOf(
		[
			'I built the "platform" team\nfrom zero to twelve engineers across three countries.',
		],
		windows,
	);
	// exact words: "built" and "countries." differ from the block's "Built" and "countries", so the span is 10
	expect(found[0]).toMatchObject({
		words: 10,
		block: "messages[0].content[0]",
	});
	expect(copiedSpansOf(["one two three four five six seven"], windows)).toEqual(
		[],
	);
	expect(copiedSpansOf([SECTION], windows)[0]).toMatchObject({
		words: 10,
		block: "system[0]",
	});
});

test("a tool_use block contributes nothing, and a JSON answer is matched on its string values", () => {
	const windows = inputWindowsOf(bodyOf());
	expect(
		copiedSpansOf(["uno two three four five six seven eight"], windows),
	).toEqual([]);
	const texts = answerTextsOf({ headline: "x", lines: [{ text: SECTION }] });
	expect(texts).toEqual(["x", SECTION]);
	expect(copiedSpansOf(texts, windows)[0]?.block).toBe("system[0]");
});

test("--answers shows the asks under their try and the copied spans once per identical group, both sides in --json", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-copied-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-11T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	const labFolder = join(folder, "w");
	records.labs.create({
		name: "w",
		source: { from: "new" },
		folder: labFolder,
	});
	for (const name of ["w", "w-2"]) {
		records.variants.add({
			name,
			lab: "w",
			snapshot: "s",
			changes: [],
			...(name === "w-2" ? { parent: "w" } : {}),
		});
		const stored = bodyOf();
		const base = join(labFolder, LAB_DIR, "variants", name);
		mkdirSync(join(base, ".."), { recursive: true });
		writeFileSync(`${base}.body`, stored.body);
		writeFileSync(
			`${base}.json`,
			JSON.stringify({ spans: stored.spans, files: {} }),
		);
	}
	const add = (
		variant: string,
		round: number,
		n: number,
		kind: "try" | "ask",
		text: string,
		failed = false,
	) =>
		records.tries.add({
			variant,
			round,
			n,
			kind,
			status: failed ? "failed" : "answered",
			cost: 0,
			sentMs: n,
			...(failed
				? { error: "500" }
				: { response: { content: [{ type: "text", text }] } }),
		});
	add("w", 1, 1, "try", SECTION);
	add("w", 1, 2, "try", SECTION);
	add("w", 1, 3, "try", "", true);
	add("w", 2, 1, "ask", "because the section says so\nmore");
	add("w-2", 1, 1, "try", "short");
	const shown = labShownFor(context, "v:w", { answers: true, with: "v:w-2" });
	expect(shown.text).toContain("asked why: because the section says so");
	// the whole answer is the section, so it reads "mostly kept" (exp-reading-3#1253), once per identical group
	expect(
		shown.text.match(/mostly kept from system\[0\] \(10 of 10 words\)/g)
			?.length,
	).toBe(1);
	const sides = (
		shown.data as { sides: { tries: { n: number; copied: unknown[] }[] }[] }
	).sides;
	expect(sides[0]?.tries.find((each) => each.n === 1)?.copied).toEqual([
		{ words: 10, block: "system[0]" },
	]);
	expect(sides[0]?.tries.find((each) => each.n === 3)?.copied).toEqual([]);
	expect(sides[1]?.tries[0]?.copied).toEqual([]);
});

test("show v:X lists an ask with its answer's first line, and its children across labs", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-nav-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-11T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "w",
		source: { from: "new" },
		folder: join(folder, "w"),
	});
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	records.labs.create({
		name: "o",
		source: { from: "variant", variant: "w" },
		folder: join(folder, "o"),
	});
	records.variants.add({
		name: "c",
		lab: "o",
		snapshot: "s",
		parent: "w",
		changes: [],
	});
	const answer = (round: number, kind: "try" | "ask", text: string) =>
		records.tries.add({
			variant: "w",
			round,
			n: 1,
			kind,
			status: "answered",
			cost: 0,
			sentMs: round,
			question: "why?",
			response: { content: [{ type: "text", text }] },
		});
	answer(1, "try", "the answer");
	answer(2, "ask", "a sound reason\nmore");
	const shown = labShownFor(context, "v:w", {});
	expect(shown.text).toContain("asked: why?  → a sound reason");
	expect(shown.text).toContain("child: v:c");
	expect(shown.next).toContain("gbench show v:c --brief");
});

// exp-reading-3#1253: a span covering at least MOSTLY_KEPT_SHARE of the answer reads "mostly kept", once, first
import { answerWordsOf, copiedLines } from "./copied-spans";

const spanOf = (words: number, block: string) => ({
	words,
	block,
	text: Array.from({ length: words }, (_, i) => `w${i}`).join(" "),
});

test("a span over 60% of the answer is 'mostly kept', first, and leaves the 3-span list", () => {
	const spans = [
		spanOf(40, "messages[4].content[0]"),
		spanOf(9, "messages[2].content[0]"),
		spanOf(8, "messages[1].content[0]"),
		spanOf(8, "system[0]"),
		spanOf(8, "messages[3].content[0]"),
	];
	const lines = copiedLines(spans, 60);
	expect(lines[0]).toBe(
		"    mostly kept from messages[4].content[0] (40 of 60 words)",
	);
	expect(lines.slice(1)).toHaveLength(3);
	expect(
		lines.slice(1).every((line) => line.includes("copied from input")),
	).toBe(true);
	expect(lines[1]).toContain("messages[2].content[0]");
});

test("exactly 60% counts; below it, no 'mostly kept'", () => {
	expect(copiedLines([spanOf(36, "a")], 60)[0]).toContain(
		"mostly kept from a (36 of 60 words)",
	);
	expect(copiedLines([spanOf(35, "a")], 60)[0]).toContain(
		"copied from input: 35 words from a",
	);
});

test("a structured answer's words are its string values only, no keys", () => {
	expect(
		answerWordsOf({
			summary: "one two three",
			items: ["four five", { why: "six" }],
			n: 7,
		}),
	).toBe(6);
	expect(answerWordsOf("one two")).toBe(2);
});

// from-request#1255: lines kept, under "mostly kept", counted by membership; the first two missing shown, cut at 60
describe("lines kept", () => {
	const block = Array.from(
		{ length: 40 },
		(_, i) => `- line number ${i + 1} of the draft`,
	).join("\n");
	const answerOf = (drop: number[]) =>
		block
			.split("\n")
			.filter((_, i) => !drop.includes(i))
			.join("\n");
	const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
	const linesFor = (
		answer: string,
		texts = new Map([["messages[1].content[0]", block]]),
	) =>
		copiedLines(
			[{ words: words(answer), block: "messages[1].content[0]", text: answer }],
			words(answer),
			texts,
			[answer],
		);

	test("2 missing: kept 38 of 40, both shown", () => {
		const lines = linesFor(answerOf([3, 7]));
		expect(lines[1]).toBe(
			'    kept 38 of 40 lines of messages[1].content[0] found in the answer; missing: "- line number 4 of the draft", "- line number 8 of the draft"',
		);
	});

	test("0 missing: no lines-kept line", () => {
		expect(linesFor(answerOf([]))).toHaveLength(1);
	});

	test("5 missing: two shown, (+3 more)", () => {
		expect(linesFor(answerOf([0, 1, 2, 3, 4]))[1]).toEndWith("(+3 more)");
	});

	test("a moved line counts as kept; a repeated line counts once by membership", () => {
		const moved = answerOf([0]).concat("\n- line number 1 of the draft");
		expect(linesFor(moved)).toHaveLength(1);
		const repeated = linesKeptOf("}\n}\nend", ["}\nend"]);
		expect(repeated).toEqual({ kept: 3, of: 3, missing: [] });
	});

	test("a line of 60 chars shows whole; a longer one is cut to 59 and …", () => {
		const sixty = "x".repeat(60);
		const long = "y".repeat(80);
		const result = linesKeptOf(`${sixty}\n${long}\nkept`, ["kept"]);
		expect(result.missing).toEqual([sixty, long]);
		const texts = new Map([
			["system[0]", `${sixty}\n${long}\n${"kept ".repeat(30)}`],
		]);
		const answer = "kept ".repeat(30);
		const shown = copiedLines(
			[{ words: 30, block: "system[0]", text: answer }],
			30,
			texts,
			[answer],
		)[1];
		expect(shown).toContain(`"${sixty}"`);
		expect(shown).toContain(`"${"y".repeat(59)}…"`);
	});

	test("a structured answer's string values are its lines; a dropped block has no text", () => {
		expect(linesKeptOf("a\nb", answerTextsOf({ lines: ["a", "b"] })).kept).toBe(
			2,
		);
		const body = Buffer.from(
			JSON.stringify({
				system: [{ type: "text", text: "kept\nlines" }],
				messages: [],
			}),
		);
		const texts = inputTextsOf({ body, spans: spansOfBody(body) });
		expect(texts.get("system[0]")).toBe("kept\nlines");
		expect(texts.has("messages[0].content[0]")).toBe(false);
	});
});
