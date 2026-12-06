// `gbench purge` (capture-hook#D14, #D24): every graph's captured calls, one graph's, everything; what a purge removed
// does not come back from the files.
import { expect, test } from "bun:test";
import { utimesSync, writeFileSync } from "node:fs";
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
	const unknown = await purgeVerb(context, purgeRequest(["nope"]));
	expect(unknown.exit).toBe(EXIT.refused);
	const both = await purgeVerb(context, purgeRequest(["agent"], { all: true }));
	expect(both.exit).toBe(EXIT.refused);

	const everyGraph = await purgeVerb(context, purgeRequest([]));
	expect(everyGraph.text).toContain("purged 1 captured call (every graph's)");
	expect(records.captured.count()).toBe(0);
	utimesSync(file(21), new Date(), new Date());
	expect(Calls.captured.readNow(records, intake)).toBe(0);

	writeFileSync(
		file(22),
		`${callLines(22, 1, NOW - 100, tagsOf("think")).join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	const all = await purgeVerb(context, purgeRequest([], { all: true }));
	expect(all.text).toContain("1 run, 1 captured call");
	expect(records.runs.countOf("agent")).toBe(0);
	expect(records.captured.count()).toBe(0);
	expect(records.graphs.get("agent")).toBeDefined();
});
