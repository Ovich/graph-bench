import { afterEach, beforeEach, expect, test } from "bun:test";
import { readVersioned } from "./versioned-read";

const asked: string[] = [];
const realFetch = globalThis.fetch;
beforeEach(() => {
	asked.length = 0;
	globalThis.fetch = (async (path: string) => {
		asked.push(path);
		return new Response(JSON.stringify({ path }), { status: 200 });
	}) as unknown as typeof fetch;
});
afterEach(() => {
	globalThis.fetch = realFetch;
});

test("a path is read once while its version stands, and again when the version changes", async () => {
	await readVersioned("/api/labs/a", "rounds-1");
	await readVersioned("/api/labs/a", "rounds-1");
	await readVersioned("/api/labs/a", "rounds-1");
	expect(asked).toEqual(["/api/labs/a"]);
	await readVersioned("/api/labs/a", "rounds-2");
	expect(asked).toEqual(["/api/labs/a", "/api/labs/a"]);
});

test("two askers of the same path and version share one request", async () => {
	await Promise.all([
		readVersioned("/api/labs/b", "v"),
		readVersioned("/api/labs/b", "v"),
	]);
	expect(asked).toEqual(["/api/labs/b"]);
});

test("a problem is not kept: the next ask tries again", async () => {
	globalThis.fetch = (async (path: string) => {
		asked.push(path);
		return new Response("down", { status: 500 });
	}) as unknown as typeof fetch;
	await readVersioned("/api/labs/e", "v");
	await Promise.resolve();
	await readVersioned("/api/labs/e", "v");
	expect(asked).toHaveLength(2);
});
