// The page's start command (no-graph-yet) is the brief's serve line, as the CLI prints it: in record form where the store
// capture works (T125), in the form gbench was invoked with (V3-18), from the one `invokedText`.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Discovery } from "../discovery";
import { invokedText } from "../lib/invoked-text";
import { GBENCH_VERSION } from "../lib/version";
import { Records } from "../records";
import { stateOf } from "./polled-state.fixture";
import { verbRoutes } from "./verb-routes";

test("V3-18: the page's start command is the brief's serve line in the invoked form", async () => {
	const saved = process.env.npm_command;
	process.env.npm_command = "exec";
	try {
		const home = mkdtempSync(join(tmpdir(), "gbench-start-command-"));
		const folder = join(home, "project");
		mkdirSync(folder);
		writeFileSync(
			join(folder, "langgraph.json"),
			JSON.stringify({ node_version: "22", graphs: { agent: "./g.ts:graph" } }),
		);
		const clock = () => new Date();
		const records = Records.open(folder, { home, clock });
		const context = {
			folder,
			clock,
			authHeader: undefined,
			records,
			defaultServers: [],
			runningServers: () => Promise.resolve([]),
		};
		const brief = await verbRoutes.brief(context, {
			verb: "brief",
			args: [],
			flags: {},
			folder,
		});
		const serve = brief.next.find((line) => line.includes("langgraph"));
		if (!serve) throw new Error("no serve line");
		const page = stateOf({
			records,
			discovery: Discovery.open(records, context),
			instance: { port: 0, startedAt: "", version: "" },
		}).langgraphConfig?.startCommand;
		expect(page).toBe(invokedText(serve));
		if (serve.includes("gbench record"))
			expect(page).toContain(`npx -y graph-bench@${GBENCH_VERSION} record -- `);
		records.close();
	} finally {
		if (saved === undefined) delete process.env.npm_command;
		else process.env.npm_command = saved;
	}
});
