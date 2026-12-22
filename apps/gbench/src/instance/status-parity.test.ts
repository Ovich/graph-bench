// T126: the page's status is the CLI's own: for each fact both say, the value the page renders from `/api/state`'s
// `status` is the line bare `gbench` prints. A new disagreement adds a row here.
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliStatus } from "@graph-bench/contracts";
import { Discovery } from "../discovery";
import { Recording } from "../recording";
import { Records } from "../records";
import { cliStatusOf } from "./cli-status";
import { serveAgent } from "./fixtures/agent-server";
import { type InstanceContext, verbRoutes } from "./verb-routes";

const stops: (() => unknown)[] = [];
afterEach(() => {
	for (const stop of stops.splice(0)) stop();
});

function contextAt(folder: string): InstanceContext {
	const home = mkdtempSync(join(tmpdir(), "gbench-parity-"));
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

const folderWith = (config?: string) => {
	const folder = join(mkdtempSync(join(tmpdir(), "gbench-parity-")), "app");
	mkdirSync(folder);
	if (config) writeFileSync(join(folder, "langgraph.json"), config);
	return folder;
};

/** Bare gbench's text and the page's status, read at once. */
async function both(context: InstanceContext, args: string[] = []) {
	const brief = await verbRoutes.brief(context, {
		verb: "brief",
		args,
		flags: {},
		folder: context.folder,
	});
	// the servers as they answer now, as the brief asks them; the poll's are the watch's, as fresh within its grace
	const status: CliStatus = cliStatusOf(
		context,
		await Discovery.open(context.records, context).viewNow(),
	);
	return { lines: brief.text.split("\n"), status };
}

/** One fact: what the page shows is a line, or the end of a line, the CLI prints. */
const parity = (lines: string[], fact: string, shown: string | undefined) => {
	expect({ fact, shown }).toEqual({ fact, shown: expect.any(String) });
	expect({
		fact,
		said: lines.some((line) => line.trim().endsWith(shown as string)),
	}).toEqual({ fact, said: true });
};

test("T126 parity: recording, store capture, each server's state and capture, as bare gbench says them", async () => {
	const server = serveAgent("agent");
	stops.push(server.stop);
	const context = contextAt(
		folderWith('{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}'),
	);
	const off = await both(context, [server.url]);
	parity(off.lines, "recording off", off.status.recording);
	parity(off.lines, "store capture", off.status.storeCapture);
	const words = off.status.servers[server.url];
	parity(off.lines, "server state", words?.state);
	parity(off.lines, "server capture", words?.capture);
	await verbRoutes.record(context, {
		verb: "record",
		args: ["on"],
		flags: { ok: "yes, record" },
		folder: context.folder,
	});
	const on = await both(context);
	expect(on.status.recording).toBe(Recording.briefLine(context.records));
	expect(on.status.recording).toContain("by 'yes, record'");
	parity(on.lines, "recording on", on.status.recording);
	server.stop();
	const gone = await both(context);
	parity(gone.lines, "server gone", gone.status.servers[server.url]?.state);
	parity(
		gone.lines,
		"not served now",
		gone.status.servers[server.url]?.notServed,
	);
}, 30_000);

test("T126 parity: an app project with no run says the brief's app project line", async () => {
	const context = contextAt(folderWith());
	const { lines, status } = await both(context);
	parity(lines, "app project", status.appProject);
});
