// A UTF-8 BOM at the start of a given file is skipped (see-graph#D40 (9)): Windows PowerShell 5.1 writes one.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readGivenText } from "./given-text";

test("an input file written with a BOM reads as its JSON", async () => {
	const path = join(mkdtempSync(join(tmpdir(), "given-")), "input.json");
	writeFileSync(path, '\uFEFF{"topic":"x"}');
	expect(JSON.parse(await readGivenText(path))).toEqual({ topic: "x" });
});
