// The page's one write (experiments#D23): Pause and Continue behind the page session, our Host and our Origin.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { servePage } from "./page-server";

const scratchHome = mkdtempSync(join(tmpdir(), "gbench-pause-"));
const port = 4421;
const origin = `http://127.0.0.1:${port}`;
const secret = "test-secret";
const records = Records.open(import.meta.dir, {
	home: scratchHome,
	clock: () => new Date(),
});
const server = servePage({
	folder: import.meta.dir,
	port,
	secret,
	verbContext: {
		folder: import.meta.dir,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	},
	onStopAsked: () => {},
});
afterAll(() => server.stop(true));

async function session(): Promise<string> {
	const minted = await fetch(`${origin}/_instance/link`, {
		method: "POST",
		headers: { authorization: `Bearer ${secret}` },
	});
	const { link } = (await minted.json()) as { link: string };
	const opened = await fetch(link, {
		redirect: "manual",
		headers: { accept: "text/html" },
	});
	return opened.headers.get("set-cookie")?.split(";")[0] ?? "";
}

const press = (path: string, headers: Record<string, string>) =>
	fetch(`${origin}/api/experiment/${path}`, { method: "POST", headers });

test("Pause sets the flag only with a session from our own origin; Continue lifts it", async () => {
	const id = records.experiments.open({
		question: "q",
		mandate: {
			question: "q",
			good: "g",
			read: ["response.content[0].text"],
			budget: 1,
			involve: { mode: "at-end" },
			peers: [],
		},
	});
	const cookie = await session();
	expect((await press("pause", { cookie })).status).toBe(403);
	expect(
		(await press("pause", { cookie, origin: "http://evil.example" })).status,
	).toBe(403);
	expect((await press("pause", { origin })).status).toBe(401);
	expect(records.experiments.get(id)?.paused).toBe(false);
	expect((await press("pause", { cookie, origin })).status).toBe(200);
	expect(records.experiments.get(id)?.paused).toBe(true);
	expect((await press("continue", { cookie, origin })).status).toBe(200);
	expect(records.experiments.get(id)?.paused).toBe(false);
});
