// Grading v2, phase 1: the bench's own scripts, and guardrails that hold the version compared, paired by case.
import { expect, test } from "bun:test";
import type { Side } from "@graph-bench/contracts";
import { rubricOf } from "../experiment/experiment-mandate";
import { BUILT_IN, scriptError } from "../lib/check-scripts";
import { checkedPairs } from "./compare-checks";
import { isClearlyMore, type JudgedPair, numbersOf } from "./compare-numbers";

const run = (name: string, reply: string, sources = "", arg = "") =>
	BUILT_IN[name]?.run({ reply, sources, case: "c", arg });

test("words: a range, either end open; it says how many", () => {
	expect(run("words", "one two three", "", "2-4")).toEqual({
		pass: true,
		why: "3 words, 2-4 asked",
	});
	expect(run("words", "one two three", "", "-2")?.pass).toBe(false);
	expect(run("words", "one two three", "", "4-")?.pass).toBe(false);
	expect(scriptError(undefined, "words 45-65")).toBeUndefined();
	expect(scriptError(undefined, "words")).toContain("range");
});

test("numbers-in-sources: every number of the reply is in the sources; none to read is no answer, never a pass", () => {
	expect(
		run("numbers-in-sources", "12 years, since 2014", "Since 2014 … 12 years"),
	).toEqual({ pass: true });
	expect(run("numbers-in-sources", "15 years", "12 years")).toEqual({
		pass: false,
		why: "not in the sources: 15",
	});
	expect(
		run(
			"numbers-in-sources",
			"15 years in 2026",
			"nothing",
			"ignore ^20\\d\\d$",
		)?.why,
	).toBe("not in the sources: 15");
	expect(run("numbers-in-sources", "15 years", "")).toBeNull();
});

test("numbers-in-sources ignore: the regex reads each number with the up to 3 words after it", () => {
	const ignoring = (reply: string) =>
		run("numbers-in-sources", reply, "Since 2014", "ignore (years?|ans)");
	expect(ignoring("10 years of career, since 2014")).toEqual({ pass: true });
	expect(ignoring("27 ans d'expérience")).toEqual({ pass: true });
	expect(ignoring("10 years and 4 teams")?.why).toBe("not in the sources: 4");
	// past three words the context ends
	expect(ignoring("4 teams led well over years")?.why).toBe(
		"not in the sources: 4",
	);
});

test("the rubric takes guardrail and script, and refuses a script it cannot run", () => {
	const read = (rubric: unknown) => rubricOf(JSON.stringify(rubric), () => "");
	const good = read({
		judged: [{ name: "true", asks: "is every fact right?", guardrail: true }],
		checks: [
			{ name: "short", passes_when: "45 to 65 words", script: "words 45-65" },
		],
	});
	expect("refused" in good).toBe(false);
	if ("refused" in good) return;
	expect(good.checks).toEqual([
		{
			name: "true",
			passesWhen: "is every fact right?",
			grader: "pairwise",
			guardrail: true,
		},
		{
			name: "short",
			passesWhen: "45 to 65 words",
			grader: "script",
			script: "words 45-65",
		},
	]);
	const wrong = read({
		judged: [{ name: "clear", asks: "is it clear?" }],
		checks: [{ name: "short", passes_when: "short", script: "words many" }],
	});
	expect("refused" in wrong && wrong.refused).toContain("range");
});

test("sign test: 6 down, none up is clear at 5 %; 5 down none up is not; up as often as down never is", () => {
	expect(isClearlyMore(6, 0)).toBe(true);
	expect(isClearlyMore(5, 0)).toBe(false);
	expect(isClearlyMore(9, 1)).toBe(true);
	expect(isClearlyMore(4, 4)).toBe(false);
});

let made = 0;
const pair = (
	of: string,
	better: Side,
	passes: Record<Side, boolean | null>,
	grades = { a: { clear: 7, true: 7 }, b: { clear: 6, true: 6 } },
): JudgedPair => ({
	case: of,
	first: "a",
	picks: { clear: better },
	words: { a: 10, b: 10 },
	isEqual: false,
	grades,
	checks: {
		a: { years: passes.a === null ? null : { pass: passes.a } },
		b: { years: passes.b === null ? null : { pass: passes.b } },
	},
	answers: `pair ${made++}`,
});
const numbers = (pairs: JudgedPair[], guardrail: boolean) =>
	numbersOf(pairs, {
		kind: "full",
		criteria: ["clear", "true"],
		scripts: [
			{ name: "years", ...(guardrail ? { guardrail: true as const } : {}) },
		],
		isShort: false,
	});

test("a version clearly worse on a script guardrail breaches it; the same script, no guardrail, is evidence alone", () => {
	const pairs = Array.from({ length: 8 }, (_, at) =>
		pair(`c${at}`, "a", { a: false, b: true }),
	);
	const gated = numbers(pairs, true);
	expect(
		gated?.evidence.find((each) => each.criterion === "years")?.guardrail,
	).toBe("breached");
	expect(gated?.evidenceLine).toContain("guardrail breached on years");
	expect(gated?.checks?.[0]).toMatchObject({
		name: "years",
		a: { count: 0, of: 8 },
		b: { count: 8, of: 8 },
		worse: "a",
	});
	expect(gated?.guardrails).toEqual([
		{ name: "years", grader: "script", state: "worse", worse: "a" },
	]);
	expect(
		numbers(pairs, false)?.evidence.find((each) => each.criterion === "years")
			?.guardrail,
	).toBeUndefined();
});

test("a guardrail no worse holds; one nothing could be read for is not checked", () => {
	const even = Array.from({ length: 8 }, (_, at) =>
		pair(`c${at}`, "a", at % 2 ? { a: false, b: true } : { a: true, b: false }),
	);
	expect(numbers(even, true)?.evidenceLine).toContain("guardrails held");
	expect(numbers(even, true)?.guardrails?.[0]?.state).toBe("no worse");
	const unread = Array.from({ length: 8 }, (_, at) =>
		pair(`c${at}`, "a", { a: null, b: null }),
	);
	expect(numbers(unread, true)?.guardrails?.[0]?.state).toBe("not checked");
	expect(numbers(unread, true)?.checks?.[0]?.unchecked).toBe(16);
	expect(numbers(unread, true)?.evidenceLine).toContain(
		"guardrails not checked on years",
	);
});

test("a judged guardrail holds the version by its per-case grades", () => {
	const worseOnTrue = Array.from({ length: 8 }, (_, at) =>
		pair(
			`c${at}`,
			"a",
			{ a: true, b: true },
			{
				a: { clear: 8, true: 4 },
				b: { clear: 5, true: 7 },
			},
		),
	);
	const found = numbersOf(worseOnTrue, {
		kind: "full",
		criteria: ["clear", "true"],
		guardrails: ["true"],
		isShort: false,
	});
	expect(
		found?.evidence.find((each) => each.criterion === "true")?.guardrail,
	).toBe("breached");
	expect(found?.guardrails).toEqual([
		{ name: "true", grader: "pairwise", state: "worse", worse: "a" },
	]);
	expect(found?.criteria.find((each) => each.name === "true")?.guardrail).toBe(
		true,
	);
});

test("the bench runs a rubric's scripts on both sides of every pair, and records each with its hash and the reply it read", () => {
	const ran = checkedPairs(
		"unused",
		[
			{
				name: "short",
				passesWhen: "short",
				grader: "script",
				script: "words -3",
				guardrail: true,
			},
		],
		[
			{
				case: "c",
				a: { variant: "x", n: 1, text: "one two" },
				b: { variant: "y", n: 1, text: "one two three four" },
			},
		],
		{},
		"replies",
		[],
	);
	expect(ran.pairs[0]?.checks).toEqual({
		a: { short: { pass: true, why: "2 words, -3 asked" } },
		b: { short: { pass: false, why: "4 words, -3 asked" } },
	});
	expect(ran.ran).toEqual([
		{
			name: "short",
			script: "words -3",
			hash: "built-in",
			reads: "replies",
			guardrail: true,
		},
	]);
});

test("a project's script runs in a process of its own, from the project's checks folder; a throw grades nothing and is reported", () => {
	const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require("node:fs");
	const { join } = require("node:path");
	const { tmpdir } = require("node:os");
	const folder = mkdtempSync(join(tmpdir(), "gbench-checks-"));
	try {
		mkdirSync(join(folder, "checks"));
		writeFileSync(
			join(folder, "checks", "has-year.mjs"),
			"export default ({ reply, arg }) => { if (reply === 'boom') throw new Error('no'); return { pass: reply.includes(arg), why: arg }; };",
		);
		const self = [process.execPath, join(import.meta.dir, "..", "main.ts")];
		const ran = checkedPairs(
			folder,
			[
				{
					name: "year",
					passesWhen: "names the year",
					grader: "script",
					script: "has-year 2024",
				},
			],
			[
				{
					case: "c",
					a: { variant: "x", n: 1, text: "in 2024" },
					b: { variant: "y", n: 1, text: "boom" },
				},
			],
			{},
			"raw",
			self,
		);
		expect(ran.failed).toEqual(["has-year throws: Error: no on 1 reply"]);
		expect(ran.pairs[0]?.checks).toEqual({
			a: { year: { pass: true, why: "2024" } },
			b: { year: null },
		});
		expect(ran.ran[0]?.hash).toMatch(/^[0-9a-f]{8}$/);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
});

test("a rubric's refusal names the field at fault", () => {
	const read = (rubric: unknown) => rubricOf(JSON.stringify(rubric), () => "");
	const refusedOf = (rubric: unknown) => {
		const given = read(rubric);
		return "refused" in given ? given.refused : "";
	};
	expect(
		refusedOf({
			judged: [{ name: "true", asks: "right?", script: "words 3" }],
			checks: [{ name: "short", passes_when: "short" }],
		}),
	).toStartWith(
		"judged true: a script is a check's, not a judged criterion's: move it to \"checks\";",
	);
	expect(
		refusedOf({
			judged: [{ name: "true", asks: "right?", guardrail: "yes" }],
			checks: [{ name: "short", passes_when: "short" }],
		}),
	).toStartWith("judged true: guardrail: true or false;");
	expect(
		refusedOf({
			judged: [{ name: "true", asks: "right?" }],
			checks: [
				{ name: "n", passes_when: "n", script: "numbers-in-sources ignore (" },
			],
		}),
	).toContain("not a regex");
	expect(scriptError(undefined, "words 65")).toBeUndefined();
});

test("a reader of the project's reads each raw reply once for every compare: a text, or left out with its why", () => {
	const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = require("node:fs");
	const { join } = require("node:path");
	const { tmpdir } = require("node:os");
	const {
		isReader,
		readerOfRule,
		readerRule,
		runReader,
	} = require("../lib/check-scripts");
	const folder = mkdtempSync(join(tmpdir(), "gbench-readers-"));
	try {
		mkdirSync(join(folder, "readers"));
		writeFileSync(
			join(folder, "readers", "summary.mjs"),
			"export default ({ reply }) => { const j = JSON.parse(reply); return j.summary ? j.summary : { leftOut: 'no summary' }; };",
		);
		expect(isReader(folder, "summary")).toBe(true);
		expect(isReader(folder, "replies.jsonl")).toBe(false);
		const rule = readerRule(folder, "summary");
		expect(rule).toMatch(/^reader:summary@[0-9a-f]{8}$/);
		expect(readerOfRule(rule)).toBe("summary");
		const self = [process.execPath, join(import.meta.dir, "..", "main.ts")];
		const ran = runReader(
			folder,
			"summary",
			[
				{ reply: '{"summary":"Ten years in sales."}', case: "c" },
				{ reply: '{"other":1}', case: "c" },
				{ reply: "not json", case: "c" },
			],
			self,
		);
		expect(ran.texts[0]).toBe("Ten years in sales.");
		expect(ran.texts[1]).toEqual({ leftOut: "no summary" });
		expect(ran.failed).toContain("reader summary throws:");
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
});
