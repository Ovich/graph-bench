// D1-11: the rail's Experiments count is the list's: every line the Experiments screen holds, a drafted one not started
// yet as one started, from one source.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExperimentSetup } from "@graph-bench/contracts";
import { stateOf } from "../instance/polled-state.fixture";
import { Records } from "../records";
import { Overview } from "./reading/overview";

test("the rail counts every line the list holds: experiments and the drafted ones not started", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-rail-count-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, {
		home,
		clock: () => new Date("2026-12-22T21:00:00Z"),
	});
	const railCount = () =>
		stateOf({
			records,
			discovery: { assistantOf: () => undefined },
			instance: { port: 1, startedAt: "", version: "" },
		}).experiments?.count;
	const listed = () => {
		const { experiments, setups = [] } = Overview.of(records);
		return experiments.length + setups.length;
	};
	try {
		expect(railCount()).toBeUndefined();
		const draft = join(folder, "warmer.experiment.md");
		writeFileSync(draft, "");
		records.setups.put({
			path: draft,
			file: "warmer.experiment.md",
			at: "2026-12-22T21:00:00.000Z",
			done: 3,
		} as unknown as ExperimentSetup & { path: string });
		// a drafted one alone is a line of the list: the rail says so
		expect(listed()).toBe(1);
		expect(railCount()).toBe(1);
		// one started beside it: a line more (its setup is the started one's, not read here)
		records.experiments.add("Is the reply warmer?", {} as never);
		expect(
			records.experiments.list().length + records.setups.list().length,
		).toBe(2);
		expect(railCount()).toBe(2);
		// its file deleted, a draft thrown away: it can't be started, so it is no line, in the list nor in the rail
		rmSync(draft);
		expect(Overview.setupsOf(records)).toEqual([]);
		expect(railCount()).toBe(1);
	} finally {
		records.close();
	}
});
