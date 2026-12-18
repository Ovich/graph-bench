// `--why-file <file|->` on resend (fix-brief-counts): accepted by the parser, its path echoed absolute.
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { typedCommandLine } from "./command-lines";
import { parseCommand } from "./verb-table";

test("resend takes --why-file, echoed by its absolute path", () => {
	for (const typed of [["resend", "w", "--why-file", "why.md"]]) {
		const parsed = parseCommand(typed);
		expect("refused" in parsed).toBe(false);
		expect(
			(parsed as { flags: Record<string, unknown> }).flags["why-file"],
		).toBe("why.md");
		expect(typedCommandLine(typed, "C:/p")).toContain(
			resolve("C:/p", "why.md"),
		);
	}
});
