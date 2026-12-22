// T106b: `thread:` with an empty or blank id names no thread: every verb that takes a thread refuses it (exit 2), never
// reading it as every run with no thread (a purge of them all).
import { afterAll, expect, test } from "bun:test";
import type { VerbRequest } from "@graph-bench/contracts";
import { shopWith } from "../experiment/shop.fixture";
import { BLANK_THREAD_WHY, isBlankThread } from "./run-names";
import { showVerb } from "./run-show";
import { resumeVerb, runVerb } from "./run-verbs";

test("T106b: a blank thread id is told apart from a thread and from a run", () => {
	for (const typed of [
		"thread:",
		"thread:  ",
		"agent/thread:",
		"agent/thread: ",
		"gbench://p/agent/thread:",
		"agent/thread:/state:x",
	])
		expect([typed, isBlankThread(typed)]).toEqual([typed, true]);
	for (const typed of [
		undefined,
		"thread:t1",
		"agent/thread:t1",
		"agent/r1",
		"agent",
		"@last",
	])
		expect([typed, isBlankThread(typed)]).toEqual([typed, false]);
});

/** An Agent Server that answers a run's first questions, so `run --thread` reaches its thread. */
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch: () => Response.json({ thread_id: "t", status: "idle", metadata: {} }),
});
afterAll(() => server.stop(true));
const url = `http://127.0.0.1:${server.port}`;

test("T106b: show, resume and run --thread refuse a blank thread id, exit 2, with how to name one", async () => {
	const { records, context } = shopWith();
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "shop", url, language: "js", state: "up" });
	const asked = (
		verb: VerbRequest["verb"],
		args: string[],
		flags: VerbRequest["flags"] = {},
	): VerbRequest => ({
		verb,
		args,
		flags,
		folder: context.folder,
		inputText: "{}",
	});
	for (const answer of [
		await showVerb(context, asked("show", ["shop/thread:"])),
		await resumeVerb(context, asked("resume", ["shop/thread: "])),
		await runVerb(context, asked("run", ["shop"], { thread: "thread:" })),
	]) {
		expect(answer.exit).toBe(2);
		expect(answer.text).toContain(BLANK_THREAD_WHY);
	}
});
