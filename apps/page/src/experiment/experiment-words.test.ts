import { expect, test } from "bun:test";
import { originalCallsWordsOf } from "./experiment-words";

test("the original's row says all only when it stands for every recorded call (F9)", () => {
	expect(originalCallsWordsOf(1, 1)).toBe("on its recorded call");
	expect(originalCallsWordsOf(3, 3)).toBe("on all 3 recorded calls");
	expect(originalCallsWordsOf(2, 3)).toBe("on 2 of 3 recorded calls");
	expect(originalCallsWordsOf(1, 3)).toBe("on 1 of 3 recorded calls");
});
