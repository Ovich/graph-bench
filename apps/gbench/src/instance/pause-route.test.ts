// The page's Pause and Continue (experiments#D23): plain POSTs, no session, Host or Origin check (index#1242 A, rule 0d).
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

const press = (path: string, headers: Record<string, string>) =>
	fetch(`${origin}/api/experiment/${path}`, { method: "POST", headers });

test("Pause sets the flag with a plain POST; Continue lifts it", async () => {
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
	expect(records.experiments.get(id)?.paused).toBe(false);
	expect((await press("pause", {})).status).toBe(200);
	expect(records.experiments.get(id)?.paused).toBe(true);
	expect((await press("continue", {})).status).toBe(200);
	expect(records.experiments.get(id)?.paused).toBe(false);
});
