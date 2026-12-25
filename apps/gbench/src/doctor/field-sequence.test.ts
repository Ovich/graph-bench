// field-019#D20: the field project's sequence, as the field met it: a gone-only [::1] row beside `application` attached on
// 127.0.0.1; doctor, its `next:` line, doctor again. Nothing is rewritten into a URL it does not own.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { detachVerb } from "../discovery/discovery-verbs";
import { Records } from "../records";
import { doctor, doctorText } from ".";

// a free port the system gives, never a fixed one another program may hold
const stub = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/ok") return Response.json({ ok: true });
		if (path === "/info")
			return Response.json({ langgraph_js_version: "0.0.0" });
		if (path === "/assistants/search")
			return Response.json([
				{ graph_id: "application", assistant_id: "a-application" },
			]);
		return new Response("no", { status: 404 });
	},
});
const PORT = stub.port;
const GONE_ONLY = `http://[::1]:${PORT}`;
const ATTACHED = `http://127.0.0.1:${PORT}`;
// doctor keeps npm's latest version in the bench home: a scratch one, never the human's
const saved = {
	GBENCH_HOME: process.env.GBENCH_HOME,
	GBENCH_NO_HUB: process.env.GBENCH_NO_HUB,
};
beforeAll(() => {
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-field-home-"));
	process.env.GBENCH_NO_HUB = "1";
});
afterAll(() => {
	stub.stop(true);
	for (const [name, value] of Object.entries(saved))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

function fieldRecords() {
	const home = mkdtempSync(join(tmpdir(), "gbench-field-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-10T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	records.servers.upsert({
		url: GONE_ONLY,
		language: "js",
		state: "cant-reach",
	});
	for (const graphId of ["agent_js", "research_js", "review_js"])
		records.graphs.upsert({
			graphId,
			url: GONE_ONLY,
			language: "js",
			state: "gone",
		});
	records.servers.upsert({
		url: ATTACHED,
		language: "js",
		state: "up",
		attachedBy: "attach",
	});
	records.graphs.upsert({
		graphId: "application",
		url: ATTACHED,
		language: "js",
		state: "up",
	});
	return { home, folder, clock, records };
}

test("doctor names the host that answered, offers detach for the gone-only server, and following it leaves application as it was", async () => {
	const { home, folder, clock, records } = fieldRecords();
	const before = records.servers.list().find((row) => row.url === ATTACHED);

	const report = await doctor(folder, { home });
	const text = doctorText(report);
	expect(text).toContain(`up on 127.0.0.1`);
	expect(text).not.toContain("localhost");
	expect(text).not.toContain("moved");
	expect(report.next).toEqual([`gbench detach '${GONE_ONLY}'`]);

	const context = { folder, clock, authHeader: undefined, records };
	const detached = await detachVerb(context, {
		verb: "detach",
		args: [GONE_ONLY],
		flags: {},
		folder,
	});
	expect(detached.exit).toBe(0);
	expect(records.servers.list().map((row) => row.url)).toEqual([ATTACHED]);
	expect(records.graphs.list().map((row) => row.graphId)).toEqual([
		"application",
	]);
	expect(records.servers.list()[0]).toEqual(
		before as NonNullable<typeof before>,
	);

	const again = await doctor(folder, { home });
	expect(again.servers.map((server) => server.finding.asked)).toEqual([
		ATTACHED,
	]);
	expect(doctorText(again)).not.toContain("not served any more");
});

test("an app, or a home told to look for nothing: no server is asked, none is missing; a bare port given is still checked", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-quiet-"));
	const app = join(home, "app");
	mkdirSync(app);
	const ofApp = await doctor(app, { home });
	expect(ofApp.servers).toEqual([]);
	expect(ofApp.anyServerDown).toBe(false);
	expect(ofApp.next).toEqual(["gbench"]);
	expect(doctorText(ofApp)).toContain(
		"no server attached, and none looked for",
	);
	const served = join(home, "served");
	mkdirSync(served);
	writeFileSync(join(served, "langgraph.json"), '{ "graphs": {} }');
	const before = process.env.GBENCH_NO_DISCOVER;
	process.env.GBENCH_NO_DISCOVER = "1";
	try {
		expect((await doctor(served, { home })).servers).toEqual([]);
		const asked = await doctor(served, { home, url: String(PORT) });
		expect(asked.servers[0]?.finding.kind).toBe("up");
	} finally {
		if (before === undefined) delete process.env.GBENCH_NO_DISCOVER;
		else process.env.GBENCH_NO_DISCOVER = before;
	}
});

test("a bare port asked while a program writes captures: its address, whole, is what the writer is held against", async () => {
	const { home, folder, records } = fieldRecords();
	mkdirSync(records.project.captureFolder, { recursive: true });
	writeFileSync(
		join(records.project.captureFolder, `${process.pid}.jsonl`),
		`${JSON.stringify({ t: Date.now(), pid: process.pid, type: "status", phase: "load", cwd: folder })}\n`,
	);
	const report = await doctor(folder, { home, url: String(PORT) });
	expect(report.captureWriters.map(({ pid }) => pid)).toEqual([process.pid]);
}, 30_000);

test("H-1: doctor says the one call the hook makes to the app's store, a declared store.seed's walk", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-walk-"));
	const app = join(home, "app");
	mkdirSync(app);
	writeFileSync(
		join(app, "gbench.json"),
		JSON.stringify({ store: { seed: [["documents"]] } }),
	);
	Records.open(app, { home, clock: () => new Date() }).close();
	const report = await doctor(app, { home });
	expect(doctorText(report)).toContain(
		'the hook lists ["documents"] once per run (declared in gbench.json)',
	);
});
