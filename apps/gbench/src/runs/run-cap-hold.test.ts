// T93: a run's estimate is held on the cap from its gate until its own cost is in, so two runs started at once can never
// pass the cap together.
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import {
	capGate,
	holdRunEstimate,
	runEstimateOf,
	setCap,
	spendingOf,
} from "../cost/spending-cap";
import { shopWith } from "../experiment/shop.fixture";
import { runVerb } from "./run-verbs";

setDefaultTimeout(20_000);

const sse = (event: string, data: unknown) =>
	`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/** An Agent Server whose runs answer slowly and call nothing: their cost never lands while the test runs. */
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/threads") return Response.json({ thread_id: "t" });
		if (path.endsWith("/state"))
			return Response.json({ values: {}, next: [], tasks: [] });
		if (path.endsWith("/runs/stream")) {
			await Bun.sleep(200);
			return new Response(sse("metadata", { run_id: crypto.randomUUID() }), {
				headers: { "content-type": "text/event-stream" },
			});
		}
		return Response.json({ thread_id: "t", status: "idle", metadata: {} });
	},
});
afterAll(() => server.stop(true));
const url = `http://127.0.0.1:${server.port}`;

test("T93: two runs started at once near the cap: the first goes, the second is refused for the first's held estimate", async () => {
	const { records, context } = shopWith({ dollars: 0 });
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "shop", url, language: "js", state: "up" });
	const { dollars } = runEstimateOf(records, "shop");
	expect(dollars).toBeGreaterThan(0);
	// room for one run and a half, nothing spent since the cap
	setCap(records, dollars * 1.5, "one run", new Date().toISOString());
	expect(spendingOf(records)?.spent.total).toBe(0);
	const run = (label: string) =>
		runVerb(context, {
			verb: "run",
			args: ["shop"],
			flags: { background: true, label },
			folder: context.folder,
			inputText: "{}",
		});
	const [first, second] = await Promise.all([run("one"), run("two")]);
	expect(first.exit).toBe(3);
	expect(second.exit).toBe(2);
	expect(second.text).toContain("held by runs under way");
});

test("T93: a hold goes when released, when its run never came, and when its run's cost is in", async () => {
	const { records } = shopWith({ dollars: 0 });
	setCap(records, 1, "a dollar", new Date().toISOString());
	const released = holdRunEstimate(records, 0.8);
	expect(capGate(records, 0.5, "a run")?.refused).toContain(
		"$0.80 held by runs under way",
	);
	released.release();
	expect(capGate(records, 0.5, "a run")).toBeUndefined();
	const neverRan = holdRunEstimate(records, 0.8);
	neverRan.toRun(Promise.resolve(undefined));
	await Bun.sleep(0);
	expect(capGate(records, 0.5, "a run")).toBeUndefined();
	// r1 ended long ago, its cost in: what it held is let go
	records.runs.update(
		{ graphId: "shop", name: "r1" },
		{ endedAt: "2026-12-19T10:00:00Z" },
	);
	const ended = holdRunEstimate(records, 0.8);
	ended.toRun({ graphId: "shop", name: "r1" });
	expect(capGate(records, 0.5, "a run")).toBeUndefined();
});
