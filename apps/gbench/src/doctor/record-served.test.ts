// T84: a server `gbench record` serves on a port of its own, not attached: doctor finds it by the record's load mark,
// its pid, then the port it holds, and never breaks on the hook lookup of a bare address (`the bench is broken: Invalid URL`).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { captureHookPaths } from "../capture";
import { Records } from "../records";
import { doctor, doctorText } from ".";

// the record-served server is this test's own process: it listens, and its pid carries the record's load mark
const stub = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/ok") return Response.json({ ok: true });
		if (path === "/info")
			return Response.json({ langgraph_js_version: "0.0.0" });
		if (path === "/assistants/search")
			return Response.json([{ graph_id: "intake", assistant_id: "a-intake" }]);
		return new Response("no", { status: 404 });
	},
});
const saved = {
	GBENCH_HOME: process.env.GBENCH_HOME,
	GBENCH_NO_HUB: process.env.GBENCH_NO_HUB,
	GBENCH_NO_DISCOVER: process.env.GBENCH_NO_DISCOVER,
};
const home = mkdtempSync(join(tmpdir(), "gbench-record-served-"));
const folder = join(home, "project");
beforeAll(() => {
	process.env.GBENCH_HOME = join(home, "bench");
	process.env.GBENCH_NO_HUB = "1";
	// this test is about finding a server: discovery on in its own scope only
	delete process.env.GBENCH_NO_DISCOVER;
	mkdirSync(folder);
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./intake.ts:graph" } }),
	);
	// the mark the hook leaves in a process a `gbench record` (here, pid 1) runs, with the project's capture folder
	const loaded = join(dirname(dirname(captureHookPaths().nodeHook)), "loaded");
	mkdirSync(loaded, { recursive: true });
	const captureFolder = Records.captureFolder(realpathSync.native(folder), {
		home,
	});
	writeFileSync(
		join(loaded, String(process.pid)),
		`1 ${Date.now()} ${captureFolder}`,
	);
});
afterAll(() => {
	stub.stop(true);
	for (const [name, value] of Object.entries(saved))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

test("T84: doctor finds a record-served server on its own port, nothing attached, and says it is up", async () => {
	const report = await doctor(folder, { home });
	const text = doctorText(report);
	expect(text).toContain(`:${stub.port}`);
	expect(text).toContain("up on 127.0.0.1");
	expect(text).toContain("store capture: on");
	expect(text).not.toContain("2024");
});

test("T84: doctor --url with a bare address while a hooked process runs answers, never Invalid URL", async () => {
	const text = doctorText(
		await doctor(folder, { url: `127.0.0.1:${stub.port}`, home }),
	);
	expect(text).toContain("up on 127.0.0.1");
});
