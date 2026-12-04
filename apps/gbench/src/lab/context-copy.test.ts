// Copy ↑'s --out (v1-F1): a path it cannot write is said in words, for a refusal (exit 2), never thrown into a 500.
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyWriteFailureOf } from "./context-copy";

const folder = mkdtempSync(join(tmpdir(), "gb-copy-out-"));

test("a missing folder, or a path that is a folder, is named; a good path is written", () => {
	expect(copyWriteFailureOf(join(folder, "nope", "copy.json"), "{}")).toContain(
		"--out: no folder",
	);
	expect(copyWriteFailureOf(folder, "{}")).toContain("--out: could not write");
	expect(copyWriteFailureOf(join(folder, "copy.json"), "{}")).toBeUndefined();
	expect(readFileSync(join(folder, "copy.json"), "utf8")).toBe("{}");
});
