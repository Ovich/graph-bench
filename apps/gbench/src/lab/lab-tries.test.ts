// A try's number (call-labs#D15): it counts on across a variant's rounds, an ask keeping the number of the try it asked.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TryRecord } from "../records";
import { Records } from "../records";

test("a later round's tries count on from the variant's last try, an ask counting none", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-tries-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, {
		home,
		clock: () => new Date("2026-12-04T10:00:00Z"),
	});
	const sent = (round: number, n: number, kind: TryRecord["kind"]) =>
		records.tries.add({
			variant: "warm-2",
			round,
			n,
			kind,
			sentMs: 0,
			status: "answered",
			bodyHash: "h",
		});
	expect(records.tries.lastTryNumberOf("warm-2")).toBe(0);
	sent(1, 1, "try");
	sent(1, 2, "try");
	sent(2, 1, "ask");
	expect(records.tries.lastTryNumberOf("warm-2")).toBe(2);
});
