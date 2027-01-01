// The bench as the poll says it, kept in the records for the page's thread (page-apart#D4): the same words, worked out as it
// starts, when a page opens, and while one is only when something moved. A killed bench's rows are gone at the next start.
import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Capture, type ProcessProbe } from "../capture";
import { systemProbe } from "../capture/capture-writers";
import { Discovery } from "../discovery";
import { Records } from "../records";
import { Checkouts } from "./checkouts";
import { pageCliStatusOf } from "./cli-status";
import { serveAgent } from "./fixtures/agent-server";
import { Instance } from "./index";
import { canonicalFolder } from "./instance-record";
import { attachedOf, startPortField } from "./menu-servers";
import { startNowWatch } from "./now-watch";
import { stateOf } from "./polled-state.fixture";
import type { InstanceContext } from "./verb-routes";

const stops: (() => unknown)[] = [];
afterEach(async () => {
	for (const stop of stops.splice(0).reverse()) await stop();
});

const EVERY_MS = 20;
/** The system's answers at once: this very process holds every port, and began before any file of it. */
const ownProbe: ProcessProbe = {
	listeningPid: () => process.pid,
	parents: () => new Map(),
	startedAt: (pids) => new Map(pids.map((pid) => [pid, 0])),
	commandLines: () => new Map(),
};
const ticks = (count: number) => Bun.sleep(EVERY_MS * count);

/** This very process writes the project's capture folder, as a hooked server does. */
function writeAsHooked({ project: { captureFolder } }: Records): void {
	mkdirSync(captureFolder, { recursive: true });
	writeFileSync(
		join(captureFolder, `${process.pid}.jsonl`),
		`${JSON.stringify({ type: "start", t: Date.now(), pid: process.pid })}\n`,
	);
}

/** A project with one server up, its checkouts, and how many pages are open. */
async function benchServing(prepare: (records: Records) => void = () => {}) {
	const home = mkdtempSync(join(tmpdir(), "gbench-now-watch-"));
	const folder = join(home, "app");
	mkdirSync(folder);
	writeFileSync(
		join(folder, "langgraph.json"),
		'{"node_version":"22","graphs":{"agent":"./g.ts:graph"}}',
	);
	const server = serveAgent("agent");
	stops.push(server.stop);
	const records = Records.open(folder, { home, clock: () => new Date() });
	stops.push(() => records.close());
	prepare(records);
	const page: InstanceContext = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		defaultServers: [],
		runningServers: () => Promise.resolve([]),
	};
	const checkouts = new Checkouts(page, () => ({
		stop: () => undefined,
		startAttached: Promise.resolve(),
	}));
	checkouts.resume(folder);
	const [context] = checkouts.contexts() as [InstanceContext];
	await Discovery.open(context.records, context).attach(server.url, "attach");
	const pages = { open: 0 };
	const keepBench = spyOn(records.now, "keepBench");
	const watch = startNowWatch(
		checkouts,
		() => pages.open,
		{ held: EVERY_MS, bench: EVERY_MS },
		async () => ownProbe,
	);
	stops.push(watch.stop);
	/** What `/api/state` answers now, of what the row holds. */
	const polled = async () => {
		const { project, langgraphConfig, servers, notAttached } = stateOf({
			records,
			attached: attachedOf(checkouts),
			...(await startPortField(checkouts)),
			instance: { port: 0, startedAt: "", version: "" },
		});
		return JSON.parse(
			JSON.stringify({
				project,
				langgraphConfig,
				servers,
				notAttached,
				status: pageCliStatusOf(checkouts),
				folder: records.project.folder,
			}),
		);
	};
	await ticks(3);
	return { records, server, pages, watch, keepBench, polled };
}

test("as the bench starts, then only while a page is open, and only once something moved: what the poll says", async () => {
	const { records, server, pages, watch, keepBench, polled } =
		await benchServing();
	expect(keepBench).toHaveBeenCalledTimes(1);
	expect(records.now.bench()).toEqual(await polled());
	expect(records.now.bench()?.servers[0]).toMatchObject({
		url: server.url,
		up: true,
	});
	const graphMade = (graphId: string) =>
		records.graphs.upsert({
			graphId,
			url: server.url,
			language: "js",
			state: "up",
		});
	// no page: what moves is not worked out
	graphMade("refunds");
	await ticks(4);
	expect(keepBench).toHaveBeenCalledTimes(1);
	pages.open = 1;
	watch.pageOpened();
	await ticks(3);
	expect(records.now.bench()).toEqual(await polled());
	const opened = keepBench.mock.calls.length;
	const mark = records.now.mark();
	await ticks(5);
	expect(keepBench).toHaveBeenCalledTimes(opened);
	expect(records.now.mark()).toBe(mark);
	graphMade("orders");
	await ticks(4);
	expect(
		records.now
			.bench()
			?.servers.flatMap(({ graphs }) => graphs.map((each) => each.graph_id)),
	).toContain("orders");
	expect(records.now.bench()).toEqual(await polled());
});

test("a start asks the system of its processes without holding the commands, a hooked server up", async () => {
	const held = (["listeningPid", "parents", "startedAt"] as const).map(
		(asked) => spyOn(systemProbe, asked),
	);
	stops.push(() => {
		for (const spy of held) spy.mockRestore();
	});
	const { records, server } = await benchServing(writeAsHooked);
	await ticks(4);
	expect(records.now.bench()?.servers.map(({ url }) => url)).toContain(
		server.url,
	);
	for (const spy of held) expect(spy).not.toHaveBeenCalled();
});

test("the hooks' probes moved, with no record written: worked out again", async () => {
	const { records, server, pages, watch, polled } = await benchServing();
	pages.open = 1;
	watch.pageOpened();
	await ticks(3);
	const before = records.now.bench()?.status.servers[server.url]?.capture;
	const hooks = spyOn(Capture, "hooksOfServersOnPoll").mockImplementation(
		(urls) => new Map(urls.map((url) => [url, "another-hook"])),
	);
	stops.push(() => hooks.mockRestore());
	await ticks(4);
	const { status, servers } = await polled();
	expect(records.now.bench()?.status).toEqual(status);
	expect(records.now.bench()?.servers).toEqual(servers);
	expect(status.servers[server.url]?.capture).not.toBe(before);
});

test("a server every graph of which is gone is out of the records and of what the page is told", async () => {
	const { records, pages, watch } = await benchServing();
	const url = "http://127.0.0.1:9";
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({
		graphId: "refunds",
		url,
		language: "js",
		state: "gone",
	});
	pages.open = 1;
	watch.pageOpened();
	await ticks(4);
	expect(records.servers.list().map((server) => server.url)).not.toContain(url);
	expect(
		records.now.bench()?.servers.map((server) => server.url),
	).not.toContain(url);
});

test("what a killed bench left as under way is gone once the next one answers", async () => {
	const saved = {
		GBENCH_HOME: process.env.GBENCH_HOME,
		GBENCH_NO_HUB: process.env.GBENCH_NO_HUB,
	};
	stops.push(() => {
		for (const [name, value] of Object.entries(saved))
			if (value === undefined) delete process.env[name];
			else process.env[name] = value;
	});
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-now-killed-"));
	process.env.GBENCH_NO_HUB = "1";
	const made = join(mkdtempSync(join(tmpdir(), "gbench-now-")), "project");
	mkdirSync(made);
	const folder = canonicalFolder(made);
	const left = Records.open(folder, { clock: () => new Date() });
	left.now.keepLine("", { doing: "v1: 3 of 18", out: [], before: 0 });
	left.now.keepLab("pace", { inFlight: { pace: 2 } });
	left.now.keepHeld({ dollars: 3 });
	left.close();
	await Instance.startOrJoin(folder);
	stops.push(async () => {
		await Instance.stop(folder);
	});
	const raw = Records.open(folder, { clock: () => new Date() });
	stops.push(() => raw.close());
	expect(raw.now.line("")).toBeUndefined();
	expect(raw.now.lab("pace")).toBeUndefined();
	expect(raw.now.held()).toBeUndefined();
	// its own state is worked out as it starts, no page open
	const giveUpAt = performance.now() + 10_000;
	while (!raw.now.bench() && performance.now() < giveUpAt) await Bun.sleep(50);
	expect(raw.now.bench()?.folder).toBe(folder);
}, 60_000);
