import { expect, test } from "bun:test";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import {
	envelopeText,
	linesByKind,
	nextLinesBeyond,
	plainMarks,
	statusNextOf,
} from "./cli-output";
import { runsAsPrinted } from "./command-lines";

test("GBENCH_ASCII=1: the answers' marks become ASCII, other text is kept", () => {
	expect(
		plainMarks("calls 3 · capture: exact 2/3 … ⚠ refusal → next — done ≈ 2×"),
	).toBe("calls 3 | capture: exact 2/3 ... ! refusal -> next - done ~ 2x");
	expect(plainMarks("Δ −0.8, 95 % CI 55–85")).toBe("delta -0.8, 95 % CI 55-85");
	expect(plainMarks("l'équipe a répondu")).toBe("l'équipe a répondu");
});

const jsonOf = (data: unknown) =>
	JSON.parse(
		envelopeText(
			{
				kind: "k",
				address: "a",
				data,
				truncated: false,
				next: [],
				text: "",
				exit: 0,
			} as unknown as VerbAnswer,
			[],
			false,
		),
	).data;

test("--json: our own figures keep eight significant digits and at least four decimals; whole numbers stay", () => {
	expect(
		jsonOf({
			cost: 0.00628193,
			onWrites: 0.0014,
			saved: 0.123456789,
			share: 0.54567,
			big: 123456.789012,
			tiny: 0.000012345678912,
			read: 120,
			dollars: { read: 0.0000143, output: 0.000015 },
			output: 0.5,
		}),
	).toEqual({
		cost: 0.00628193,
		onWrites: 0.0014,
		saved: 0.12345679,
		share: 0.54567,
		big: 123456.789,
		tiny: 0.000012345679,
		read: 120,
		dollars: { read: 0.0000143, output: 0.000015 },
		output: 0.5,
	});
});

test("--json: the project's own values are copied as they are, one test per kind of key", () => {
	const odd = 0.123456789012;
	const kept = jsonOf({
		values: { t: odd },
		value: odd,
		payload: [odd],
		old: odd,
		new: { n: odd },
		before: odd,
		after: odd,
		result: { r: odd },
		response: { usage: { x: odd } },
		body: { temperature: odd },
		sent: { top_p: odd },
		declared: { minimum: odd },
		parameters: { temperature: odd },
		otherParams: { top_p: odd },
		toolChoice: { weight: odd },
		thinking: { budget: odd },
		input: { score: odd },
		output: [odd],
		step: { shape: "appended", items: [odd] },
	});
	expect(kept).toEqual({
		values: { t: odd },
		value: odd,
		payload: [odd],
		old: odd,
		new: { n: odd },
		before: odd,
		after: odd,
		result: { r: odd },
		response: { usage: { x: odd } },
		body: { temperature: odd },
		sent: { top_p: odd },
		declared: { minimum: odd },
		parameters: { temperature: odd },
		otherParams: { top_p: odd },
		toolChoice: { weight: odd },
		thinking: { budget: odd },
		input: { score: odd },
		output: [odd],
		step: { shape: "appended", items: [odd] },
	});
});

test("--json: `items` not beside an appended shape are ours; the envelope's data is not a project's value", () => {
	expect(jsonOf({ shape: "keyed", items: [0.123456789] })).toEqual({
		shape: "keyed",
		items: [0.12345679],
	});
});

/** What `printAnswer` writes to a pipe, as bytes read as UTF-8. */
const piped = (env: Record<string, string>) => {
	const script = `import { printAnswer } from ${JSON.stringify(`${import.meta.dir}/cli-output.ts`)}; printAnswer({ kind: "k", address: "a", data: {}, truncated: false, next: [], exit: 0, text: "v1 vs original   improved  \u0394 +0.8   30 W \u00b7 8 L" }, []);`;
	const run = Bun.spawnSync(["bun", "-e", script], {
		env: { ...process.env, ...env },
		stdout: "pipe",
		windowsHide: true,
	});
	return new TextDecoder().decode(run.stdout);
};

test("piped, the marks stay UTF-8, so the block for the human reaches the chat as the page shows it; ASCII only when asked", () => {
	expect(piped({ GBENCH_ASCII: "" })).toContain("Δ +0.8   30 W · 8 L");
	expect(piped({ GBENCH_ASCII: "1" })).toContain("delta +0.8   30 W | 8 L");
});

test("next: holds only what runs as printed; what is left to fill in, or is no command, is a hint", () => {
	const runs = [
		"gbench show v2/r4",
		"gbench why v2/r4/1 'is 3 < 4, and why?'",
		"npx @langchain/langgraph-cli dev --no-browser",
		'cd "../a b" && uv run langgraph dev',
		"git worktree add ../app-work -b app-work 1a2b3c4",
	];
	const told = [
		"gbench budget 2.00 --ok '<their words>'",
		"gbench attach <url>",
		"gbench purge '<graph_id>'",
		"gbench why <version>/<case> '<question>'",
		"gbench resend … (a value no shell quoting carries: not runnable as printed)",
		"if your server moved: the same with its new URL",
		'fix gbench.json: { "versions": {} }',
	];
	expect([...runs, ...told].filter(runsAsPrinted)).toEqual(runs);
});

test("the typed line again is kept while it still runs; once it failed another comes first, and alone it stays the next one", () => {
	const answer = (exit: VerbAnswer["exit"], ...more: string[]): VerbAnswer => ({
		kind: "try",
		address: "a",
		text: "",
		data: {},
		truncated: false,
		next: ["gbench try ../v7", ...more],
		exit,
	});
	const next = (...asked: Parameters<typeof answer>) =>
		nextLinesBeyond(answer(...asked), "gbench try ../v7");
	expect(next(EXIT.stillRunning, "gbench show")).toEqual([
		"gbench try ../v7",
		"gbench show",
	]);
	expect(next(EXIT.failed, "gbench show")).toEqual(["gbench show"]);
	expect(next(EXIT.refused)).toEqual(["gbench try ../v7"]);
	// V8-7: a hint saying the fix is no other line to run: the typed one stays the next, after it
	const fixFirst = {
		...answer(EXIT.failed),
		next: ["fix the code its log names and commit, then:", "gbench try ../v7"],
	};
	expect(nextLinesBeyond(fixFirst, "gbench try ../v7")).toEqual(fixFirst.next);
});

test("CLI decision 2: next: runs as printed, the person's yes is an ask:, a value to write a fill:, the rest a hint:", () => {
	const answer = (...next: string[]): VerbAnswer => ({
		kind: "k",
		address: "a",
		data: {},
		truncated: false,
		next,
		text: "",
		exit: EXIT.refused,
	});
	expect(
		linesByKind(
			answer(
				"gbench record on --ok '<their words>'",
				"gbench run intake --input-file <input.json> --seed <file|run>",
				"fill: gbench record -- <your app's start command>",
				"fill: its questions, under better and must not worsen",
				"if your server moved: the same with its new URL",
				"gbench show intake",
			),
			["run", "intake"],
		),
	).toEqual({
		hint: ["if your server moved: the same with its new URL"],
		ask: ["gbench record on --ok '<their words>'"],
		fill: [
			"gbench run intake --input-file <input.json> --seed <file|run>",
			"gbench record -- <your app's start command>",
			"its questions, under better and must not worsen",
		],
		next: ["gbench show intake"],
	});
	const envelope = JSON.parse(
		envelopeText(answer(), ["gbench show intake"], false, {
			ask: ["gbench record on --ok '<their words>'"],
			fill: [],
		}),
	);
	expect(envelope).toMatchObject({
		ask: ["gbench record on --ok '<their words>'"],
		next: ["gbench show intake"],
	});
	expect(envelope).not.toHaveProperty("fill");
});

test("T116d: a verb's answer with nothing to do points to bare gbench; bare gbench, a refusal or a line to act on never", () => {
	const none = { next: [], ask: [], fill: [] };
	const done = { exit: EXIT.done };
	expect(statusNextOf(done, ["budget"], none)).toEqual(["gbench"]);
	expect(statusNextOf(done, ["show", "agent/r1", "--store"], none)).toEqual([
		"gbench",
	]);
	// bare gbench, with or without a URL, is the status itself
	expect(statusNextOf(done, [], none)).toEqual([]);
	expect(statusNextOf(done, ["http://localhost:2391"], none)).toEqual([]);
	// a refusal says what to type, or nothing
	expect(statusNextOf({ exit: EXIT.refused }, ["budget", "x"], none)).toEqual(
		[],
	);
	// its own next, or the person's ask, comes first
	expect(
		statusNextOf(done, ["run", "agent"], {
			...none,
			next: ["gbench wait agent"],
		}),
	).toEqual(["gbench wait agent"]);
	expect(
		statusNextOf(done, ["budget"], {
			...none,
			ask: ["gbench budget 5 --ok '<their words>'"],
		}),
	).toEqual([]);
});
