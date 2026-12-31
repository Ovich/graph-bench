import { describe, expect, test } from "bun:test";
import { unifiedDiff } from "./file-diff";
import { keptEndings } from "./reading/lab-files";

describe("an edited file keeps its parent's line endings", () => {
	const parent = { "a.md": "one\ntwo\nthree\n" };

	test("a CRLF edit of an LF file is sent as LF, its one changed line alone", () => {
		const kept = keptEndings(parent, { "a.md": "one\r\ntwo!\r\nthree\r\n" });
		expect(kept["a.md"]).toBe("one\ntwo!\nthree\n");
	});

	test("an LF edit of a CRLF file is sent as CRLF", () => {
		const kept = keptEndings(
			{ "a.md": "one\r\ntwo\r\n" },
			{ "a.md": "one\ntwo!\n" },
		);
		expect(kept["a.md"]).toBe("one\r\ntwo!\r\n");
	});

	test("a change of endings alone was meant, and stays", () => {
		const kept = keptEndings(parent, { "a.md": "one\r\ntwo\r\nthree\r\n" });
		expect(kept["a.md"]).toBe("one\r\ntwo\r\nthree\r\n");
	});
});

describe("a diff counts lines whatever their endings", () => {
	test("only the line whose text changed is marked; the endings are said once", () => {
		const lines = unifiedDiff(
			"a.md",
			"one\ntwo\nthree\nfour\nfive\nsix\nseven\n",
			"one\r\ntwo\r\nthree\r\nfour\r\nfive\r\nsix\r\nseven!\r\n",
		);
		expect(lines).toContain("line endings: LF → CRLF");
		expect(lines.filter((line) => line.startsWith("-"))).toEqual([
			"--- a/a.md",
			"-seven",
		]);
		expect(lines.filter((line) => line.startsWith("+"))).toEqual([
			"+++ b/a.md",
			"+seven!",
		]);
	});
});
