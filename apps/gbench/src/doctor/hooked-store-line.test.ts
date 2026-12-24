// T39 item 1: right after `gbench record … <serve>`, a hooked server with no graph call yet: its capture line and the
// store capture line say the same, both from the hook its process loaded (its load mark), never from a written entry.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { captureHookPaths } from "../capture";
import { doctor, doctorText } from ".";

// the hooked server is this test's own process: it listens, and its pid carries the hook's load mark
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
const SERVER = `http://127.0.0.1:${stub.port}`;
const saved = {
	GBENCH_HOME: process.env.GBENCH_HOME,
	GBENCH_NO_HUB: process.env.GBENCH_NO_HUB,
};
beforeAll(() => {
	process.env.GBENCH_HOME = mkdtempSync(join(tmpdir(), "gbench-hooked-home-"));
	process.env.GBENCH_NO_HUB = "1";
});
afterAll(() => {
	stub.stop(true);
	for (const [name, value] of Object.entries(saved))
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

test("T39: a hooked server up, no graph call yet: the store capture line says it hooked, as its own line does", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-hooked-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { intake: "./intake.ts:graph" } }),
	);
	const report = async () =>
		doctorText(await doctor(folder, { url: SERVER, home }));
	expect(await report()).toContain(
		"store capture: off (no server here loads the hook",
	);
	// the mark this build's hook leaves as the server's process loads it
	const hookFolder = dirname(dirname(captureHookPaths().nodeHook));
	mkdirSync(join(hookFolder, "loaded"), { recursive: true });
	writeFileSync(join(hookFolder, "loaded", String(process.pid)), "");
	const text = await report();
	expect(text).toContain("capture on · no graph call since it started");
	expect(text).toContain(
		`store capture: on · ${SERVER} hooked (this build), no graph call since it started`,
	);
	expect(text).not.toContain("no server here loads the hook");
});

test("F13: an app of Python alone, with no langgraph.json: doctor's store line offers no gbench record; a Node app's does", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-python-app-"));
	const storeLineOf = async (name: string, projectFile: string) => {
		const folder = join(home, name);
		mkdirSync(folder);
		writeFileSync(join(folder, projectFile), "{}");
		const text = doctorText(await doctor(folder, { url: SERVER, home }));
		return text.split("\n").find((line) => line.includes("store capture:"));
	};
	expect(await storeLineOf("python-app", "requirements.txt")).toContain(
		"store capture: off · the store hook captures Node graphs only, and this app is Python",
	);
	expect(await storeLineOf("node-app", "package.json")).toContain(
		"gbench record <your app's command>",
	);
});
