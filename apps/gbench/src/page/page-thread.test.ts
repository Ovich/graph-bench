// The page's thread as the machinery sees it (page-apart#D2, #D3): it holds the address, hands on as asked and streams the
// answer back, counts the pages open, and is started again when it ends by itself.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freeLoopbackPort } from "../lib/free-port";
import type { ProcessFault } from "../lib/process-fault";
import { Records } from "../records";
import { PageThread } from ".";

const stops: (() => unknown)[] = [];
/** The workers started, the newest last: a test ends one as a crash would. */
const workers: Worker[] = [];
const BunWorker = globalThis.Worker;
globalThis.Worker = class extends BunWorker {
	constructor(...args: ConstructorParameters<typeof Worker>) {
		super(...args);
		workers.push(this);
	}
};
afterEach(async () => {
	for (const stop of stops.splice(0).reverse()) await stop();
});

/** Records with nothing in them, as the machinery opens them before it starts the thread. */
function recordsOpened() {
	const folder = mkdtempSync(join(tmpdir(), "gbench-page-"));
	const records = Records.open(folder, {
		home: join(folder, "home"),
		clock: () => new Date(),
	});
	stops.push(() => records.close());
	return {
		folder,
		recordsPath: join(records.project.recordsFolder, "records.sqlite"),
	};
}

/** A stand-in for the machinery, and the page's thread before it. */
async function served(
	answer: (request: Request) => Response | Promise<Response>,
) {
	const machinery = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		idleTimeout: 0,
		fetch: answer,
	});
	stops.push(() => machinery.stop(true));
	const told = {
		pages: [] as number[],
		faults: [] as ProcessFault[],
		gaveUp: [] as string[],
	};
	const page = await PageThread.start({
		port: freeLoopbackPort(),
		...recordsOpened(),
		machinery: `http://127.0.0.1:${machinery.port}`,
		startedAt: "",
		onPages: (open) => told.pages.push(open),
		onFault: (fault) => told.faults.push(fault),
		onGaveUp: (why) => told.gaveUp.push(why),
	});
	stops.push(() => page.stop());
	return { at: `http://127.0.0.1:${page.port}`, page, machinery, told };
}

/** Waits until `isSo`, 10 s at most. */
async function until(isSo: () => boolean | Promise<boolean>) {
	for (let tries = 0; tries < 200; tries++) {
		if (await isSo()) return;
		await Bun.sleep(50);
	}
	throw new Error("not so within 10 s");
}
/** A drawing nobody kept: the one read handed on for good. */
const HANDED_ON = "/api/graphs/shop/structure";
const answers = (at: string) =>
	fetch(`${at}${HANDED_ON}`).then(
		({ ok }) => ok,
		() => false,
	);

test("a request is handed on as it came, its answer given back as it was", async () => {
	const { at } = await served(async (request) => {
		const { pathname, search } = new URL(request.url);
		return Response.json(
			{
				asked: `${request.method} ${pathname}${search}`,
				body: await request.text(),
				secret: request.headers.get("authorization"),
			},
			{ status: 409, headers: { "x-own": "kept" } },
		);
	});
	const read = await fetch(`${at}/api/graphs/a%2Fb/structure?at=1%202`);
	expect([read.status, read.headers.get("x-own")]).toEqual([409, "kept"]);
	expect(read.headers.get("content-type")).toStartWith("application/json");
	expect(await read.json()).toEqual({
		asked: "GET /api/graphs/a%2Fb/structure?at=1%202",
		body: "",
		secret: null,
	});
	const posted = await fetch(`${at}/_instance/verb/show`, {
		method: "POST",
		headers: { authorization: "Bearer s" },
		body: "{}",
	});
	expect(await posted.json()).toEqual({
		asked: "POST /_instance/verb/show",
		body: "{}",
		secret: "Bearer s",
	});
});

test("an address of the page's that nobody answers is 404, the machinery not asked", async () => {
	let asked = 0;
	const { at } = await served(() => {
		asked++;
		return new Response("");
	});
	expect((await fetch(`${at}/api/nothing-here`)).status).toBe(404);
	expect(asked).toBe(0);
});

test("an answer is streamed as it is made, its caller's leaving passed on", async () => {
	let isLeft = false;
	const { at } = await served(
		(request) =>
			new Response(
				new ReadableStream({
					start(controller) {
						controller.enqueue(new TextEncoder().encode("data: 1\n\n"));
						request.signal.addEventListener("abort", () => {
							isLeft = true;
						});
					},
				}),
				{ headers: { "content-type": "text/event-stream" } },
			),
	);
	const leaving = new AbortController();
	const feed = await fetch(`${at}${HANDED_ON}`, { signal: leaving.signal });
	expect(feed.headers.get("content-type")).toBe("text/event-stream");
	// the first piece is here while the answer goes on
	const first = await feed.body?.getReader().read();
	expect(new TextDecoder().decode(first?.value)).toBe("data: 1\n\n");
	expect(isLeft).toBe(false);
	leaving.abort();
	await until(() => isLeft);
});

test("the feed tells an open page to look, and the pages open are counted", async () => {
	const { at, told } = await served(() => new Response(""));
	const leaving = new AbortController();
	const feed = await fetch(`${at}/api/live`, { signal: leaving.signal });
	expect(feed.headers.get("content-type")).toBe("text/event-stream");
	const first = await feed.body?.getReader().read();
	expect(new TextDecoder().decode(first?.value)).toBe('data: {"seq":0}\n\n');
	await until(() => told.pages.at(-1) === 1);
	leaving.abort();
	await until(() => told.pages.at(-1) === 0);
	expect(told.pages).toEqual([1, 0]);
});

test("no answer from the machinery: 502, the page itself still served", async () => {
	const { at, machinery } = await served(() => new Response(""));
	await machinery.stop(true);
	const refused = await fetch(`${at}${HANDED_ON}`);
	expect([refused.status, await refused.text()]).toEqual([
		502,
		"the bench is not answering",
	]);
	expect((await fetch(at)).headers.get("content-type")).toContain("text/html");
});

test("the address held by another program: the start says so, as Bun.serve does", async () => {
	const held = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch: () => new Response(""),
	});
	stops.push(() => held.stop(true));
	const refused = PageThread.start({
		port: held.port as number,
		...recordsOpened(),
		machinery: "http://127.0.0.1:1",
		startedAt: "",
		onPages: () => {},
		onFault: () => {},
		onGaveUp: () => {},
	});
	await expect(refused).rejects.toMatchObject({ code: "EADDRINUSE" });
});

test("a thread that ends is started again on the same address, 3 times in a minute; the 4th is given up, with why", async () => {
	const { at, told } = await served(() => new Response("ok"));
	for (const times of [1, 2, 3]) {
		const started = workers.length;
		workers.at(-1)?.terminate();
		await until(() => workers.length > started && answers(at));
		expect(told.faults).toHaveLength(times);
		expect(told.faults.at(-1)?.where).toBe(
			"the page's thread ended, started again",
		);
	}
	expect(told.gaveUp).toEqual([]);
	workers.at(-1)?.terminate();
	await until(() => told.gaveUp.length === 1);
	expect(told.gaveUp[0]).toContain("ended 4 times within a minute");
	expect(await answers(at)).toBe(false);
}, 60_000);

test("stopped, the address is free and nothing starts it again", async () => {
	const { at, page, told } = await served(() => new Response("ok"));
	await page.stop();
	await Bun.sleep(300);
	expect(await answers(at)).toBe(false);
	expect(told.faults).toEqual([]);
});
