// No website can drive the index across sites (T98, AGENTS.md rule 0d's exception): a POST a page of another site can
// send without a preflight (`no-cors`, text/plain or a form) is refused and changes nothing; the index's own JSON passes.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ActionDeps } from "./hub-actions";
import { serveHubPage } from "./hub-server";
import { forgetSizes } from "./projects";
import { testHome } from "./test-homes";

/** What a cross-site page can send with no preflight: a simple POST, its body typed as text or a form. */
const SIMPLE_TYPES = [
	"text/plain;charset=UTF-8",
	"application/x-www-form-urlencoded",
	"multipart/form-data; boundary=x",
];

test("a simple cross-site POST to purge, delete-home, open or stop is refused (415) and changes nothing; the index's own JSON passes", async () => {
	forgetSizes();
	const home = testHome();
	const live = home.project("alpha", { pid: null });
	const gone = home.project("gamma", { gone: true });
	const acted: string[] = [];
	let stopAsked = false;
	const deps: ActionDeps = {
		answers: async () => false,
		start: async (folder) => {
			acted.push(`start ${folder}`);
			return "http://localhost:47205/";
		},
		purge: async (folder) => {
			acted.push(`purge ${folder}`);
			throw new Error("not reached");
		},
	};
	const index = serveHubPage({
		benchHome: home.benchHome,
		port: 0,
		deps,
		onStopAsked: () => {
			stopAsked = true;
		},
	});
	const origin = `http://127.0.0.1:${index.port}`;
	const asks: [string, unknown][] = [
		["/api/purge", { olderThan: "1h" }],
		["/api/delete-home", { key: gone.key }],
		[`/api/open/${live.key}`, {}],
		["/_hub/stop", {}],
	];
	const homeOfGone = join(home.benchHome, "projects", gone.key);
	for (const [path, body] of asks)
		for (const type of SIMPLE_TYPES) {
			const refused = await fetch(`${origin}${path}`, {
				method: "POST",
				headers: { "content-type": type },
				body: JSON.stringify(body),
			});
			expect([path, type, refused.status]).toEqual([path, type, 415]);
			expect(refused.headers.get("access-control-allow-origin")).toBeNull();
		}
	await Bun.sleep(80);
	expect(acted).toEqual([]);
	expect(stopAsked).toBe(false);
	expect(existsSync(homeOfGone)).toBe(true);
	// the index's own call, as its page sends it
	const deleted = await fetch(`${origin}/api/delete-home`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ key: gone.key }),
	});
	expect(deleted.status).toBe(200);
	expect(existsSync(homeOfGone)).toBe(false);
	await index.stop(true);
});

test("no GET of the index changes anything: opening a stopped project's link starts nothing", async () => {
	forgetSizes();
	const home = testHome();
	const stopped = home.project("beta", { pid: null });
	const started: string[] = [];
	const index = serveHubPage({
		benchHome: home.benchHome,
		port: 0,
		deps: {
			answers: async () => false,
			start: async (folder) => {
				started.push(folder);
				return "";
			},
			purge: async () => {
				throw new Error("not reached");
			},
		},
		onStopAsked: () => {},
	});
	const origin = `http://127.0.0.1:${index.port}`;
	for (const path of [
		`/open/${stopped.key}`,
		`/api/open/${stopped.key}`,
		"/api/purge",
		"/api/delete-home",
		"/_hub/stop",
	])
		await fetch(`${origin}${path}`, { redirect: "manual" });
	expect(started).toEqual([]);
	expect((await fetch(`${origin}/_hub/ping`)).status).toBe(200);
	await index.stop(true);
});

test("the index's GET-only routes refuse any other method with 405 and its Allow (T118): a POST to a project's link starts nothing", async () => {
	forgetSizes();
	const home = testHome();
	const stopped = home.project("eta", { pid: null });
	const started: string[] = [];
	const index = serveHubPage({
		benchHome: home.benchHome,
		port: 0,
		deps: {
			answers: async () => false,
			start: async (folder) => {
				started.push(folder);
				return "";
			},
			purge: async () => {
				throw new Error("not reached");
			},
		},
		onStopAsked: () => {},
	});
	const origin = `http://127.0.0.1:${index.port}`;
	for (const path of ["/", `/open/${stopped.key}`, "/api/projects"]) {
		const refused = await fetch(`${origin}${path}`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: "{}",
		});
		expect([path, refused.status]).toEqual([path, 405]);
		expect(refused.headers.get("allow")).toBe("GET, HEAD");
	}
	expect(started).toEqual([]);
	expect((await fetch(`${origin}/`)).status).toBe(200);
	expect((await fetch(`${origin}/api/projects`)).status).toBe(200);
	const purge = await fetch(`${origin}/api/purge`);
	expect([purge.status, purge.headers.get("allow")]).toEqual([405, "POST"]);
	await index.stop(true);
});
