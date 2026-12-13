import { expect, test } from "bun:test";
import type { VerbAnswer } from "@graph-bench/contracts";
import { envelopeText, plainMarks } from "./cli-output";

test("piped text: the answers' marks become ASCII, other text is kept", () => {
	expect(
		plainMarks("calls 3 · capture: exact 2/3 … ⚠ refusal → next — done ≈ 2×"),
	).toBe("calls 3 | capture: exact 2/3 ... ! refusal -> next - done ~ 2x");
	expect(plainMarks("l'équipe a répondu")).toBe("l'équipe a répondu");
});

test("--json: a cost's four parts keep eight decimals, token counts stay whole", () => {
	const answer = {
		kind: "cost",
		address: "gbench://p/g/r",
		data: {
			cost: 0.00239657,
			dollars: {
				read: 0,
				written: 0.00237,
				plain: 0.0000143,
				output: 0.000015,
			},
			read: 120,
			share: 0.54567,
		},
		truncated: false,
		next: [],
		text: "",
		exit: 0,
	} as unknown as VerbAnswer;
	expect(JSON.parse(envelopeText(answer, [], false)).data).toEqual({
		cost: 0.00239657,
		dollars: { read: 0, written: 0.00237, plain: 0.0000143, output: 0.000015 },
		read: 120,
		share: 0.5457,
	});
});
