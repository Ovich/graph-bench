// A one-time link sets a session once; used again it gives none (grounding#D9, #D20).
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { servePage } from "./page-server";

const scratchHome = mkdtempSync(join(tmpdir(), "gbench-link-"));

const port = 4181;
const secret = "test-secret";
const server = servePage({
	folder: import.meta.dir,
	port,
	secret,
	verbContext: {
		folder: import.meta.dir,
		clock: () => new Date(),
		authHeader: undefined,
		records: Records.open(import.meta.dir, {
			home: scratchHome,
			clock: () => new Date(),
		}),
	},
	onStopAsked: () => {},
});
afterAll(() => server.stop(true));

const html = { accept: "text/html,application/xhtml+xml" };

async function mintedLink(): Promise<string> {
	const minted = await fetch(`http://127.0.0.1:${port}/_instance/link`, {
		method: "POST",
		headers: { authorization: `Bearer ${secret}` },
	});
	return ((await minted.json()) as { link: string }).link;
}

test("a one-time link used twice gives no session the second time", async () => {
	const minted = await fetch(`http://127.0.0.1:${port}/_instance/link`, {
		method: "POST",
		headers: { authorization: `Bearer ${secret}` },
	});
	const { link } = (await minted.json()) as { link: string };

	const first = await fetch(link, { redirect: "manual", headers: html });
	expect(first.status).toBe(302);
	const session = first.headers.get("set-cookie")?.split(";")[0] ?? "";
	const state = await fetch(`http://127.0.0.1:${port}/api/state`, {
		headers: { cookie: session },
	});
	expect(state.status).toBe(200);

	const second = await fetch(link, { redirect: "manual", headers: html });
	expect(second.status).toBe(401);
	expect(second.headers.get("set-cookie")).toBeNull();
});

test("the session holds after another cookie the browser sends first", async () => {
	const minted = await fetch(`http://127.0.0.1:${port}/_instance/link`, {
		method: "POST",
		headers: { authorization: `Bearer ${secret}` },
	});
	const { link } = (await minted.json()) as { link: string };
	const opened = await fetch(link, { redirect: "manual", headers: html });
	const session = opened.headers.get("set-cookie")?.split(";")[0] ?? "";
	const state = await fetch(`http://127.0.0.1:${port}/api/state`, {
		headers: { cookie: `other_app=1; ${session}` },
	});
	expect(state.status).toBe(200);
});

test("a HEAD and an Accept-less GET leave the link unspent; a browser load then spends it", async () => {
	const link = await mintedLink();
	const head = await fetch(link, { method: "HEAD", redirect: "manual" });
	expect(head.status).toBe(200);
	expect(head.headers.get("set-cookie")).toBeNull();
	const checker = await fetch(link, {
		redirect: "manual",
		headers: { accept: "*/*" },
	});
	expect(checker.status).toBe(200);
	expect(checker.headers.get("set-cookie")).toBeNull();
	const browser = await fetch(link, { redirect: "manual", headers: html });
	expect(browser.status).toBe(302);
	expect(browser.headers.get("set-cookie")).not.toBeNull();
	const again = await fetch(link, { redirect: "manual", headers: html });
	expect(again.status).toBe(401);
});
