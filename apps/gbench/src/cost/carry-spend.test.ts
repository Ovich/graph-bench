// T119: a gather carries a dropped checkout's spend made since the kept cap was set, as the cap counts it; what it spent
// before is not counted, as the gather's line says ("their spend since the budget was set counted on it").
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { carrySpend, spendingOf } from ".";
import { setCap } from "./spending-cap";

const SINCE = "2026-12-10T00:00:00.000Z";

function homeWithTries(name: string, tries: { at: string; cost: number }[]) {
	const home = mkdtempSync(join(tmpdir(), "gbench-carry-"));
	const folder = join(home, name);
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	records.labs.create({
		name: "w",
		source: { from: "new" },
		folder: join(folder, "w"),
	});
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	for (const [n, { at, cost }] of tries.entries())
		records.tries.add({
			variant: "w",
			round: 1,
			n: n + 1,
			kind: "try",
			status: "answered",
			cost,
			sentMs: Date.parse(at),
		});
	return records;
}

test("a dropped checkout's spend since the kept cap was set is carried; before it, not", () => {
	const into = homeWithTries("kept", []);
	setCap(into, 10, "ten dollars", SINCE);
	const from = homeWithTries("dropped", [
		{ at: "2026-12-01T00:00:00.000Z", cost: 2 },
		{ at: "2026-12-11T00:00:00.000Z", cost: 0.5 },
	]);
	carrySpend(from, into);
	expect(spendingOf(into)?.spent.labs).toBeCloseTo(0.5);
	from.close();
	into.close();
});
