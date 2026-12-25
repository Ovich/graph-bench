// SH3-7, SH3-8: the CLI names a run one way, and refuses a thread id the server would refuse before anything is sent.
import { afterAll, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { shopWith } from "../experiment/shop.fixture";
import { runVerb, seededRunAnswer } from "./run-verbs";

const opened: { close(): void }[] = [];
const asked: string[] = [];
/** An Agent Server that answers anything, counting what it was asked of threads and runs. */
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch: (request) => {
		const path = new URL(request.url).pathname;
		if (/threads|runs/.test(path)) asked.push(path);
		return Response.json({ thread_id: "t", status: "idle", metadata: {} });
	},
});
afterAll(() => {
	server.stop(true);
	for (const records of opened) records.close();
});
const url = `http://127.0.0.1:${server.port}`;

test("SH3-7: run --thread with an id that is no UUID is refused before anything is sent, with a next line", async () => {
	const { records, context } = shopWith();
	opened.push(records);
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "shop", url, language: "js", state: "up" });
	asked.length = 0;
	const answer = await runVerb(context, {
		verb: "run",
		args: ["shop"],
		flags: { thread: "not-a-uuid" },
		folder: context.folder,
		inputText: "{}",
	});
	expect(answer.exit).toBe(2);
	expect(answer.text).toContain("not a UUID");
	expect(answer.text).not.toContain("answered 400");
	expect(answer.next.length).toBeGreaterThan(0);
	expect(asked).toEqual([]);
});

test("SH3-8: a seeded run that ended is named by its run, rN, its thread a fact after", async () => {
	const { records, context } = shopWith();
	opened.push(records);
	const threadId = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";
	const seed = { items: [{}], namespaces: [["documents"]] };
	const answer = await seededRunAnswer(
		context,
		"shop",
		seed as unknown as Parameters<typeof seededRunAnswer>[2],
		{ id: "s1", threadId, ended: Promise.resolve({ run: "r11" }) } as never,
		false,
	);
	expect(answer.exit).toBe(EXIT.done);
	expect(answer.text.startsWith("shop/r11  ran on the original's server")).toBe(
		true,
	);
	expect(answer.text).not.toContain(`shop/thread:${threadId}`);
	expect(answer.text).toContain(`thread ${threadId}`);
	expect(answer.next).toEqual(["gbench show shop/r11"]);
});
