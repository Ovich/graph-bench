// The page's thread before a stand-in for the machinery, on records a test writes: what the machinery is asked is listed.
import { afterEach } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BenchNow, Records } from "../records";
import { PageThread } from ".";

const stops: (() => unknown)[] = [];
afterEach(async () => {
	for (const stop of stops.splice(0).reverse()) await stop();
});

export const benchNow = (folder: string, more: Partial<BenchNow> = {}) =>
	({
		project: { folder, name: "shop" },
		langgraphConfig: null,
		servers: [],
		notAttached: [],
		status: { lines: [] },
		folder,
		...more,
	}) as unknown as BenchNow;

function emptyProject() {
	const folder = mkdtempSync(join(tmpdir(), "gbench-thread-"));
	const records = Records.open(folder, {
		home: join(folder, "home"),
		clock: () => new Date(),
	});
	stops.push(() => records.close());
	return { folder, records };
}

export async function threadServed(
	answer: (request: Request) => Response | Promise<Response> = () =>
		new Response("the machinery's"),
	/** The project whose records it reads: an empty one of its own, unless told. */
	{ folder, records } = emptyProject(),
) {
	const asked: string[] = [];
	const machinery = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		idleTimeout: 0,
		fetch: (request) => {
			const { pathname, search } = new URL(request.url);
			asked.push(`${pathname}${search}`);
			return answer(request);
		},
	});
	stops.push(() => machinery.stop(true));
	const faults: string[] = [];
	const page = await PageThread.start({
		port: 0,
		folder,
		recordsPath: join(records.project.recordsFolder, "records.sqlite"),
		machinery: `http://127.0.0.1:${machinery.port}`,
		startedAt: "2026-12-31T00:00:00.000Z",
		onPages: () => {},
		onFault: ({ what }) => faults.push(what),
		onGaveUp: () => {},
	});
	stops.push(() => page.stop());
	return {
		at: `http://127.0.0.1:${page.port}`,
		folder,
		records,
		asked,
		faults,
	};
}
