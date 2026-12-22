// The brief's first line is gbench's version and whether the store capture works here (CLI decision 13); with no graph
// server running, recording comes first, the server's start line after it as the optional path (store-capture §15).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { invokedLine, RECORD_ON_LINE } from "../lib/command-lines";
import { GBENCH_VERSION } from "../lib/version";
import { Records } from "../records";
import { verbRoutes } from "./verb-routes";

test("no server running: the version and store-capture line first, then record on before the server's start", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-brief-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({
			node_version: "20",
			graphs: { intake: "./src/intake.ts:graph" },
		}),
	);
	const clock = () => new Date();
	const records = Records.open(folder, { home, clock });
	const answer = await verbRoutes.brief(
		{
			folder,
			clock,
			authHeader: undefined,
			records,
			defaultServers: [],
			runningServers: () => Promise.resolve([]),
		},
		{ verb: "brief", args: [], flags: {}, folder },
	);
	expect(answer.text.split("\n")[0]).toMatch(
		new RegExp(
			`^graph-bench ${GBENCH_VERSION.replaceAll(".", "\\.")} · store capture: (on|off \\(.+\\))$`,
		),
	);
	// V3-7: the name once, then the version: never rewritten as the command gbench was invoked with
	const header = answer.text.split("\n")[0] as string;
	expect(invokedLine(header, `npx -y graph-bench@${GBENCH_VERSION}`)).toBe(
		header,
	);
	// the person's Activity says what was read, never the version line (V2-18)
	expect(answer.said).toBe("read the bench's brief");
	expect(answer.next[0]).toBe(RECORD_ON_LINE);
	expect(answer.next[1]).toContain("langgraph");
	records.close();
});
