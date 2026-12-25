// T122: the brief's "since the last brief" says how many graphs an attach found, never one of them as if alone.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { FOUND_HERE } from "./attached-servers";
import { briefVerb } from "./discovery-verbs";

test("an attach of 3 graphs from a server is said as 3 graphs, each named", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-brief-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	const url = "http://127.0.0.1:47819";
	records.servers.upsert({ url, language: "python", state: "up" });
	for (const graphId of ["agent_py", "intake_py", "review_py"])
		records.graphs.upsert({ graphId, url, language: "python", state: "up" });
	records.activity.add({
		kind: "event",
		act: true,
		graphId: "agent_py",
		text: `attached agent_py from ${url}${FOUND_HERE}`,
	});
	const told = await briefVerb(
		{
			folder,
			clock: () => new Date(),
			authHeader: undefined,
			records,
			defaultServers: [],
			runningServers: async () => [],
		} as never,
		{ verb: "brief", args: [], flags: {}, folder },
	);
	expect(told.text).toContain(
		`attached 3 graphs from ${url}${FOUND_HERE}: agent_py, intake_py, review_py`,
	);
	records.close();
}, 30_000);
