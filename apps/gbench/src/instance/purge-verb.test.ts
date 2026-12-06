// `gbench purge` (capture-hook#D14, #D24): every graph's captured calls, one graph's, everything; what a purge removed
// does not come back from the files.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Calls } from "../calls";
import {
	callLines,
	clock,
	folderWith,
	NOW,
	runWithModelCalls,
	tagsOf,
} from "../calls/capture-fixture-files";
import { Lab } from "../lab";
import { purgeVerb } from "./purge-verb";

function purgeRequest(
	args: string[],
	flags: Record<string, string | boolean> = {},
) {
	return { verb: "purge" as const, args, flags, folder: "" };
}

test("purge: every graph's, one graph's, everything; what a purge removed does not come back from the files", async () => {
	const { records, intake, file, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	runWithModelCalls(records, ["think"]);
	records.graphs.upsert({
		graphId: "agent",
		url: "http://127.0.0.1:2170",
		language: "js",
		state: "up",
	});
	writeFileSync(
		file(21),
		`${[
			...callLines(21, 1, NOW - 300, tagsOf("think")),
			...callLines(
				21,
				2,
				NOW - 200,
				tagsOf("think", { run_id: "other-run", assistant_id: "asst-other" }),
			),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	expect(records.captured.count()).toBe(2);

	const one = await purgeVerb(context, purgeRequest(["agent"]));
	expect(one.exit).toBe(EXIT.done);
	expect(one.text).toContain("purged 1 captured call of agent");
	expect(records.captured.count()).toBe(1);
	expect(one.text).toContain(
		"left 21.jsonl: it also holds calls of other graphs",
	);
	expect(existsSync(file(21))).toBe(true);
	const unknown = await purgeVerb(context, purgeRequest(["nope"]));
	expect(unknown.exit).toBe(EXIT.refused);
	const both = await purgeVerb(context, purgeRequest(["agent"], { all: true }));
	expect(both.exit).toBe(EXIT.refused);

	const everyGraph = await purgeVerb(context, purgeRequest([]));
	expect(everyGraph.text).toContain("purged 1 captured call (every graph's)");
	expect(records.captured.count()).toBe(0);
	expect(everyGraph.text).toContain("removed 1 capture file");
	expect(existsSync(file(21))).toBe(false);
	expect(Calls.captured.readNow(records, intake)).toBe(0);

	writeFileSync(
		file(22),
		`${callLines(22, 1, NOW - 100, tagsOf("think")).join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	mkdirSync(join(Lab.folderOf(records.project.recordsFolder), "a-lab"), {
		recursive: true,
	});
	const all = await purgeVerb(context, purgeRequest([], { all: true }));
	expect(all.text).toContain("1 run, 1 captured call");
	expect(all.text).toContain("1 capture file and 1 lab folder");
	expect(existsSync(Lab.folderOf(records.project.recordsFolder))).toBe(false);
	expect(existsSync(file(22))).toBe(false);
	expect(records.runs.countOf("agent")).toBe(0);
	expect(records.captured.count()).toBe(0);
	expect(records.graphs.get("agent")).toBeDefined();
});

test("purge leaves a capture file a running process still writes, and says so", async () => {
	const { records, intake, file, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	writeFileSync(
		file(process.pid),
		`${callLines(process.pid, 1, NOW - 100, tagsOf("think")).join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const purged = await purgeVerb(context, purgeRequest([]));
	expect(records.captured.count()).toBe(0);
	expect(purged.text).toContain(
		`left ${process.pid}.jsonl: process ${process.pid} still writes it`,
	);
	expect(existsSync(file(process.pid))).toBe(true);
});
