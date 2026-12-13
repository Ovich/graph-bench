import { expect, test } from "bun:test";
import { markWords } from "./marks";

test("an overall mark reads passed or not passed; a named check keeps its name", () => {
	expect(markWords({ pass: true })).toBe("✓ passed");
	expect(markWords({ pass: false })).toBe("✕ not passed");
	expect(markWords({ check: "short", pass: false })).toBe("✕ short");
	expect(markWords({ check: "short", pass: true })).toBe("✓ short");
});
