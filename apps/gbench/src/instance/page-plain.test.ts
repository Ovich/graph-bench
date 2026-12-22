// The bench's page is plain (index#1242 A, rule 0d): `/`, a deep path and the read API answer with no token, cookie or
// session; no route is left that refuses for want of one.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freeLoopbackPort } from "../lib/free-port";
import { Records } from "../records";
import { pageUrlOf } from ".";
import { servePage } from "./page-server";

const scratchHome = mkdtempSync(join(tmpdir(), "gbench-plain-"));
// a port the system gives: two suites at once never share one
const port = freeLoopbackPort();
const origin = `http://localhost:${port}`;
const records = Records.open(import.meta.dir, {
	home: scratchHome,
	clock: () => new Date(),
});
const server = servePage({
	folder: import.meta.dir,
	port,
	secret: "test-secret",
	verbContext: {
		folder: import.meta.dir,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	},
	onStopAsked: () => {},
});
afterAll(() => server.stop(true));

test("the page's address is a plain localhost URL on the bench's port", () => {
	expect(pageUrlOf({ port })).toBe(`${origin}/`);
});

test("`/` and a deep path serve the page, with no token, cookie or session", async () => {
	for (const path of ["/", "/calls/application/turn%205/0001"]) {
		const response = await fetch(`${origin}${path}`);
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type") ?? "").toContain("text/html");
		expect(response.headers.get("set-cookie")).toBeNull();
	}
});

test("the read API answers with no cookie, from any Host", async () => {
	expect((await fetch(`${origin}/api/state`)).status).toBe(200);
	expect((await fetch(`http://127.0.0.1:${port}/api/state`)).status).toBe(200);
	expect((await fetch(`${origin}/api/nothing-here`)).status).toBe(404);
});

test("no link route is left", async () => {
	const minted = await fetch(`${origin}/_instance/link`, { method: "POST" });
	expect(minted.status).toBe(404);
});

test("a simple cross-site POST (no-cors, text/plain) to Record is refused (415) and changes nothing; the page's own JSON passes (T98)", async () => {
	const recordingNow = async () =>
		(
			(await (await fetch(`${origin}/api/state`)).json()) as {
				recording: unknown;
			}
		).recording;
	const before = await recordingNow();
	for (const path of ["/api/record/on", "/api/record/off", "/_instance/stop"]) {
		const refused = await fetch(`${origin}${path}`, {
			method: "POST",
			headers: { "content-type": "text/plain;charset=UTF-8" },
			body: "{}",
		});
		expect([path, refused.status]).toEqual([path, 415]);
		expect(refused.headers.get("access-control-allow-origin")).toBeNull();
	}
	expect(await recordingNow()).toEqual(before);
	const recorded = await fetch(`${origin}/api/record/on`, {
		method: "POST",
		headers: { "content-type": "application/json" },
	});
	expect(recorded.status).toBe(200);
	expect(await recordingNow()).not.toEqual(before);
});

test("a simple cross-site POST to a calibration label is refused (415) and labels nothing (T98, T114)", async () => {
	const refused = await fetch(`${origin}/api/experiments/1/calibration`, {
		method: "POST",
		headers: { "content-type": "text/plain;charset=UTF-8" },
		body: JSON.stringify({ label: "a", item: "1" }),
	});
	expect(refused.status).toBe(415);
	expect(refused.headers.get("access-control-allow-origin")).toBeNull();
	expect(records.calibrations.of(1)).toEqual([]);
	// the page's own JSON reaches the route (its answer the experiment's, never the 415)
	const asked = await fetch(`${origin}/api/experiments/1/calibration`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ label: "a", item: "1" }),
	});
	expect(asked.status).not.toBe(415);
});

test("a GET-only route refuses any other method with 405 and its Allow (T118); the page's own GETs and actions still answer", async () => {
	for (const path of ["/", "/calls/application/turn%205/0001", "/api/state"]) {
		const refused = await fetch(`${origin}${path}`, {
			method: "POST",
			headers: { "content-type": "text/plain;charset=UTF-8" },
			body: "{}",
		});
		expect([path, refused.status]).toEqual([path, 405]);
		expect(refused.headers.get("allow")).toBe("GET, HEAD");
		expect(await refused.text()).not.toContain("<html");
	}
	expect((await fetch(`${origin}/`)).status).toBe(200);
	expect((await fetch(`${origin}/api/state`)).status).toBe(200);
	// a route made for POST names its own method; a path that is not there is 404 for every method
	const asGet = await fetch(`${origin}/api/record/on`);
	expect([asGet.status, asGet.headers.get("allow")]).toEqual([405, "POST"]);
	expect(
		(await fetch(`${origin}/api/nothing-here`, { method: "POST" })).status,
	).toBe(404);
	const recorded = await fetch(`${origin}/api/record/off`, {
		method: "POST",
		headers: { "content-type": "application/json" },
	});
	expect(recorded.status).toBe(200);
});
