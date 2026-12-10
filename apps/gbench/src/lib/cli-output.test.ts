import { expect, test } from "bun:test";
import { plainMarks } from "./cli-output";

test("piped text: the answers' marks become ASCII, other text is kept", () => {
	expect(
		plainMarks("calls 3 · capture: exact 2/3 … ⚠ refusal → next — done ≈ 2×"),
	).toBe("calls 3 | capture: exact 2/3 ... ! refusal -> next - done ~ 2x");
	expect(plainMarks("l'équipe a répondu")).toBe("l'équipe a répondu");
});
