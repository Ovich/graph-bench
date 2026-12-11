import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { devHome, readState, shims, writeState } from "./dev-loop";

test("shims run the gbench entry with all arguments; state round-trips", () => {
	const s = shims(join("x", "src"), "abc123");
	expect(s["gbench-dev.cmd"]).toContain('main.ts" %*');
	expect(s["gbench-dev.cmd"]).toContain("set GBENCH_BUILD=abc123");
	expect(s["gbench-dev.ps1"]).toContain("@($args");
	expect(s["gbench-dev"]).toContain("GBENCH_BUILD=abc123 exec bun");
	expect(s["gbench-dev"]).toContain('main.ts" "$@"');
	const home = mkdtempSync(join(tmpdir(), "dev-loop-"));
	mkdirSync(devHome(home), { recursive: true });
	expect(readState(home)).toBeUndefined();
	writeState(home, { ref: "origin/main", sha: "abc" });
	expect(readState(home)).toEqual({ ref: "origin/main", sha: "abc" });
	expect(readFileSync(join(devHome(home), "state.json"), "utf8")).toContain(
		"abc",
	);
});
