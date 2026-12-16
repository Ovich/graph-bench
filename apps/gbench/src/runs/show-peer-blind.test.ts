// A peer's reads `--by` before it filed print no `next:` line without `--by` (experiments#D18, v3-F1).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VerbRequest } from "@graph-bench/contracts";
import { Records } from "../records";
import { showVerb } from "./run-show";

const clock = () => new Date("2026-12-05T10:00:00Z");

test("a peer's reads --by before it filed print no next: line without --by", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-peer-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({ name: "w", source: { from: "new" }, folder });
	records.variants.add({ name: "w-2", lab: "w", snapshot: "s", changes: [] });
	const id = records.experiments.open({
		question: "q",
		mandate: {
			question: "q",
			read: ["response.content[0].text"],
			budget: 1,
			involve: { mode: "at-end" },
			peers: [{ name: "editor", looksFor: "a terse editor" }],
		},
	});
	records.experiments.update(id, { state: "agreed" });
	records.tries.add({
		variant: "w-2",
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
		cost: 0.001,
		sentMs: 1,
		experiment: id,
	});
	const reads: [string, Record<string, string | boolean>][] = [
		["@exp", {}],
		[`exp:${id}`, {}],
		["v:w-2", { brief: true }],
	];
	for (const [address, flags] of reads) {
		const request: VerbRequest = {
			verb: "show",
			args: [address],
			flags: { ...flags, by: "editor" },
			folder,
		};
		const read = await showVerb(context, request);
		expect(read.next.length).toBeGreaterThan(0);
		for (const line of read.next) expect(line).toContain("--by editor");
	}
});
