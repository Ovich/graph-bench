import { expect, test } from "bun:test";
import type { VerbAnswer } from "@graph-bench/contracts";
import { envelopeText, plainMarks } from "./cli-output";

test("piped text: the answers' marks become ASCII, other text is kept", () => {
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
