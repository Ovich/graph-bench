// The channels filled before a step, told from what the records hold of them, no value read.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";

test("the last state before the step, at its own level; a value kept is filled whatever it is, but an empty one", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-filled-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	const run = { graphId: "g", name: "r1" };
	const add = (at: number, namespace: string, next: string, values: unknown) =>
		records.state.addCheckpoint(run, {
			namespace,
			checkpointId: `c${at}`,
			step: at,
			next: [next],
			values,
			createdAt: "2026-12-29T10:00:00Z",
		});
	add(0, "", "write", { early: "x" });
	add(1, "refine:t1", "write", { inner: "x", note: [] });
	add(2, "", "write", {
		zero: 0,
		no: false,
		text: "x",
		list: [""],
		blank: "",
		none: null,
		bare: [],
		object: {},
	});
	add(3, "", "send", { after: "x" });
	const at = (node: string, namespace: string) =>
		records.state.filledBefore(run, { node, namespace })?.sort();
	expect(at("write", "")).toEqual(["list", "no", "text", "zero"]);
	expect(at("write", "refine:t9")).toEqual(["inner"]);
	expect(at("plan", "")).toBeUndefined();
	records.close();
});
