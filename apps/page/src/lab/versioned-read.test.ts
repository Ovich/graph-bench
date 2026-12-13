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
	await readVersioned("/api/labs/a", "rounds-1", 1);
	await readVersioned("/api/labs/a", "rounds-1", 2);
	await readVersioned("/api/labs/a", "rounds-1", 3);
	expect(asked).toEqual(["/api/labs/a"]);
	await readVersioned("/api/labs/a", "rounds-2", 3);
	expect(asked).toEqual(["/api/labs/a", "/api/labs/a"]);
});

test("two askers of the same path and version share one request", async () => {
	await Promise.all([
		readVersioned("/api/labs/b", "v", 1),
		readVersioned("/api/labs/b", "v", 1),
	]);
	expect(asked).toEqual(["/api/labs/b"]);
});

test("a path read at every change is read again at each live seq, none twice at the same one", async () => {
	await readVersioned("/api/labs/c", "v", 5, true);
	await readVersioned("/api/labs/c", "v", 5, true);
	await readVersioned("/api/labs/c", "v", 6, true);
	expect(asked).toEqual(["/api/labs/c", "/api/labs/c"]);
});

test("a read made before the first seq arrived stands for it, then the next seq reads again", async () => {
	await readVersioned("/api/labs/d", "v", 0);
	await readVersioned("/api/labs/d", "v", 7, true);
	expect(asked).toEqual(["/api/labs/d"]);
	await readVersioned("/api/labs/d", "v", 8, true);
	expect(asked).toEqual(["/api/labs/d", "/api/labs/d"]);
});

test("a problem is not kept: the next ask tries again", async () => {
	globalThis.fetch = (async (path: string) => {
		asked.push(path);
		return new Response("down", { status: 500 });
	}) as unknown as typeof fetch;
	await readVersioned("/api/labs/e", "v", 1);
	await Promise.resolve();
	await readVersioned("/api/labs/e", "v", 1);
	expect(asked).toHaveLength(2);
});
