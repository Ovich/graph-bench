import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderSize } from "./folder-size";

test("folderSize sums every file under the folder; a missing folder is 0", () => {
	const dir = mkdtempSync(join(tmpdir(), "gbench-size-"));
	writeFileSync(join(dir, "a"), "12345");
	mkdirSync(join(dir, "sub"));
	writeFileSync(join(dir, "sub", "b"), "123");
	expect(folderSize(dir)).toBe(8);
	expect(folderSize(join(dir, "missing"))).toBe(0);
});
