// A long text held in an output is compared by its own lines, wherever it sits; what holds it reads as it is written.
import { expect, test } from "bun:test";
import { outputDiff } from "./output-diff";

const asOutput = (value: unknown) => JSON.stringify(value, null, 2);
/** The changed lines as an answer marks them, each after its field. */
const saidOf = (before: unknown, after: unknown) => {
	const [one, other] = [before, after].map((each) =>
		typeof each === "string" ? each : asOutput(each),
	) as [string, string];
	const { same, changed } = outputDiff(one, other);
	return {
		same,
		changed: changed.map(({ mark, field, text }) =>
			field ? `${mark} ${field}: ${text}` : `${mark} ${text}`,
		),
	};
};
const LONG = Array.from({ length: 94 }, (_, at) => `line ${at}`);
const withTwoChanged = LONG.map((line, at) =>
	at === 20 || at === 70 ? `${line}, changed` : line,
);

test("94 lines in a state's field, 2 differ: those two, and the text's own 92 the same", () => {
	expect(
		saidOf({ shown: LONG.join("\n") }, { shown: withTwoChanged.join("\n") }),
	).toEqual({
		same: 92,
		changed: [
			"- shown: line 20",
			"+ shown: line 20, changed",
			"- shown: line 70",
			"+ shown: line 70, changed",
		],
	});
});

test("nested, and in a list: each line under its own field, an item added before the others moves none of them", () => {
	expect(
		saidOf(
			{ plan: { day: 1, text: "a\nb\nc" } },
			{ plan: { day: 2, text: "a\nB\nc" } },
		),
	).toEqual({
		same: 3,
		changed: [
			'-     "day": 1,',
			'+     "day": 2,',
			"- plan.text: b",
			"+ plan.text: B",
		],
	});
	expect(
		saidOf({ parts: ["a\nb", "c\nd"] }, { parts: ["new\none", "a\nb", "c\nD"] })
			.changed,
	).toEqual([
		"+ parts[0]: new",
		"+ parts[0]: one",
		"- parts[1]: d",
		"+ parts[2]: D",
	]);
});

test("a field only one side has, a text that was one line, a number and a short field", () => {
	expect(
		saidOf({ n: 1, shown: "a" }, { n: 2, shown: "a\nb", notes: "x\ny" }),
	).toEqual({
		same: 1,
		changed: [
			'-   "n": 1,',
			'+   "n": 2,',
			"+ shown: b",
			"+ notes: x",
			"+ notes: y",
		],
	});
});

test("\\r\\n on one side alone changes nothing", () => {
	expect(saidOf({ shown: "a\r\nb\r\nc" }, { shown: "a\nb\nc" })).toEqual({
		same: 3,
		changed: [],
	});
	expect(
		saidOf({ shown: "a\r\nb\r\nc" }, { shown: "a\nB\nc" }).changed,
	).toEqual(["- shown: b", "+ shown: B"]);
});

test("a JSON text a model wrote: on one line, fenced, in a field, in a whole graph's changed state", () => {
	const wrote = (reply: string) => JSON.stringify({ reply, sure: true });
	const changed = ["- reply: b", "+ reply: B"];
	expect(saidOf(wrote("a\nb"), wrote("a\nB"))).toEqual({ same: 2, changed });
	const fenced = (reply: string) =>
		`Here it is:\n\`\`\`json\n${asOutput({ reply })}\n\`\`\``;
	expect(saidOf(fenced("a\nb"), fenced("a\nB")).changed).toEqual(changed);
	expect(
		saidOf({ said: wrote("a\nb") }, { said: wrote("a\nB") }).changed,
	).toEqual(["- said.reply: b", "+ said.reply: B"]);
	const state = (reply: string) =>
		`### state changed\nreply: ${JSON.stringify(reply)}\nmessages (+1): ${JSON.stringify([{ text: reply }])}`;
	expect(saidOf(state("a\nb"), state("a\nB")).changed).toEqual([
		...changed,
		"- messages[0].text: b",
		"+ messages[0].text: B",
	]);
});

test("a long line without breaks stays one; a text with nothing long in it reads as it is written", () => {
	const long = "word ".repeat(400);
	expect(saidOf({ shown: long }, { shown: `${long}more` })).toEqual({
		same: 2,
		changed: [`-   "shown": "${long}"`, `+   "shown": "${long}more"`],
	});
	expect(saidOf('print("a\\nb")\nx', 'print("a\\nB")\nx')).toEqual({
		same: 1,
		changed: ['- print("a\\nb")', '+ print("a\\nB")'],
	});
});

test("two that read the same but hold it otherwise are never said to be the same", () => {
	expect(
		saidOf({ parts: ["a\nb", "c\nd"] }, { parts: ["a\nb\nc\nd"] }).changed
			.length,
	).toBeGreaterThan(0);
});
