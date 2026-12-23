// IS-5: bare `gbench --json` carries data.servers, the brief's own rows; a server down, when this bench last saw it answer.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { bareBriefData } from "./bare-brief-data";
import { serveAgent } from "./fixtures/agent-server";
import { type InstanceContext, verbRoutes } from "./verb-routes";

const stops: (() => unknown)[] = [];
afterEach(() => {
	for (const stop of stops.splice(0)) stop();
});

function contextAt(): InstanceContext {
	const home = mkdtempSync(join(tmpdir(), "gbench-bare-"));
	const folder = join(home, "app");
	mkdirSync(folder);
	writeFileSync(
		join(folder, "langgraph.json"),
		'{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}',
	);
	const records = Records.open(folder, { home, clock: () => new Date() });
	stops.push(() => records.close());
	return {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
}

type ServerRow = { url: string; lastSeenAt?: string };

test("IS-5: bare gbench --json's servers are the brief's rows; a server down carries when it was last seen answering", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt();
	const brief = (args: string[] = []) =>
		verbRoutes.brief(context, {
			verb: "brief",
			args,
			flags: {},
			folder: context.folder,
		});
	const up = bareBriefData((await brief([server.url])).data, "not set");
	expect(up.servers).toEqual(up.brief.servers as unknown[]);
	const upRow = (up.servers as ServerRow[]).find(
		({ url }) => url === server.url,
	);
	expect(upRow?.lastSeenAt).toBeUndefined();
	server.stop();
	const down = bareBriefData((await brief()).data, "set");
	expect(down.servers).toEqual(down.brief.servers as unknown[]);
	expect(down.brief.labSends).toBe("set");
	const downRow = (down.servers as ServerRow[]).find(
		({ url }) => url === server.url,
	);
	expect(Date.parse(downRow?.lastSeenAt ?? "")).toBeGreaterThan(0);
}, 30_000);
