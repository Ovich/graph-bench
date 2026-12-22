// A model call asked why: its own request and answer sent back with the question, on the budget, once; what cannot be asked.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import type { SampleRecord } from "../records";
import { type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { whyVerb } from "./why-verb";

// git runs several times a version
setDefaultTimeout(20_000);

const QUESTION = "Why not the day first?";
const asked: { body: Record<string, unknown>; key: string | null }[] = [];
let api: ReturnType<typeof Bun.serve>;

const events = [
	{
		type: "message_start",
		message: { role: "assistant", usage: { input_tokens: 900 } },
	},
	{
		type: "content_block_start",
		index: 0,
		content_block: { type: "text", text: "" },
	},
	{
		type: "content_block_delta",
		index: 0,
		delta: { type: "text_delta", text: "The prompt puts thanks first." },
	},
	{ type: "content_block_stop", index: 0 },
	{
		type: "message_delta",
		delta: { stop_reason: "end_turn" },
		usage: { output_tokens: 40 },
	},
	{ type: "message_stop" },
];

beforeAll(() => {
	api = Bun.serve({
		port: 0,
		hostname: "127.0.0.1",
		fetch: async (request) => {
			asked.push({
				body: (await request.json()) as Record<string, unknown>,
				key: request.headers.get("x-api-key"),
			});
			return new Response(
				events
					.map(
						(each) => `event: ${each.type}\ndata: ${JSON.stringify(each)}\n\n`,
					)
					.join(""),
				{ headers: { "content-type": "text/event-stream" } },
			);
		},
	});
});
afterAll(() => api.stop(true));

const call = (
	step: string,
	text: string,
	more: Partial<SampleRecord["calls"][number]> = {},
): SampleRecord["calls"][number] => ({
	node: step,
	step,
	model: "claude-haiku-5-5",
	usage: {},
	cost: 0.01,
	cache: { read: 0, write: 0 },
	request: {
		model: "claude-haiku-5-5",
		max_tokens: 300,
		stream: true,
		tools: [{ name: "look" }],
		tool_choice: { type: "any" },
		messages: [{ role: "user", content: "When does it arrive?" }],
	},
	response: { role: "assistant", parts: [{ type: "text", text }] },
	...more,
});

/** A shop whose version holds one replay with these calls. */
async function shopWithCalls(calls: SampleRecord["calls"]): Promise<Shop> {
	const shop = shopWith();
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", "late");
	await shop.tryIt(worktree, { until: "replays" });
	const found = shop.records.samples.get(
		shop.sent.find((id) => id.includes("/v1/")) as string,
	) as SampleRecord;
	const id = `exp:1/${found.caseName}/v1/9`;
	shop.records.samples.add({ ...found, id, calls });
	shop.records.experiments.hold(1, {
		caseName: found.caseName,
		version: "v1",
		k: 9,
		sampleId: id,
	});
	return shop;
}

const why = (shop: Shop, at: string, question = QUESTION, key = "stub") =>
	whyVerb(shop.context, {
		verb: "why",
		args: [`v1/${shop.cases()[0]}${at}`, question],
		flags: {},
		folder: shop.folder,
		...(key
			? { send: { apiKey: key, baseUrl: `http://127.0.0.1:${api.port}` } }
			: {}),
	});

test("the step's last call is asked with its own request and answer; the others are offered; asked again, nothing is sent", async () => {
	const shop = await shopWithCalls([
		call("write", "a plan"),
		call("write", "thank you, late"),
		call("send", "polished"),
	]);
	const name = shop.cases()[0];
	const left = shop.sent.length;
	const answer = await why(shop, "/4");
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain("call 2 write · claude-haiku-5-5 asked");
	expect(answer.text).toContain("    The prompt puts thanks first.");
	expect(answer.text).toContain("a lead to try, no proof");
	expect(answer.next).toEqual([
		`gbench why v1/${name}/4/1 '${QUESTION}'`,
		`gbench show v1/${name}/4`,
	]);
	const [{ body, key } = { body: {}, key: null }] = asked.splice(0);
	expect(key).toBe("stub");
	expect(body.tools).toEqual([{ name: "look" }]);
	expect(body.tool_choice).toBeUndefined();
	expect(body.messages).toEqual([
		{ role: "user", content: "When does it arrive?" },
		{ role: "assistant", content: [{ type: "text", text: "thank you, late" }] },
		{ role: "user", content: [{ type: "text", text: QUESTION }] },
	]);
	const again = await why(shop, "/4");
	expect(again.text).toContain("The prompt puts thanks first.");
	expect(again.text).toContain("asked before, nothing sent");
	expect(asked).toHaveLength(0);
	expect(shop.sent).toHaveLength(left);
	expect(
		shop.records.samples.questionsSpentSince("2026-01-01"),
	).toBeGreaterThan(0);
	// another one by its number
	expect((await why(shop, "/4/3")).text).toContain("call 3 send");
	asked.splice(0);
});

test("a request that was not captured is rebuilt from its messages, and said so; a tool it called is answered as not run", async () => {
	const shop = await shopWithCalls([
		call("write", "", {
			request: [
				{ role: "system", parts: [{ type: "text", text: "Be kind." }] },
				{ role: "user", parts: [{ type: "text", text: "When?" }] },
			],
			response: {
				role: "assistant",
				parts: [
					{ type: "thinking", text: "hm" },
					{ type: "tool_use", id: "t1", name: "look", input: { n: 1 } },
				],
			},
		}),
	]);
	const answer = await why(shop, "/4");
	expect(answer.text).toContain("asked without the tools and settings it had");
	const [sent] = asked.splice(0);
	expect(sent?.body.messages).toEqual([
		{ role: "user", content: [{ type: "text", text: "When?" }] },
		{
			role: "assistant",
			content: [{ type: "tool_use", id: "t1", name: "look", input: { n: 1 } }],
		},
		{
			role: "user",
			content: [
				{
					type: "tool_result",
					tool_use_id: "t1",
					content: "not run: asked instead",
				},
				{ type: "text", text: QUESTION },
			],
		},
	]);
});

test("refused, nothing sent: no key, another maker's model, a call that is not there, no question", async () => {
	const shop = await shopWithCalls([
		call("write", "x", { model: "gpt-5" }),
		call("send", "y"),
	]);
	const other = await why(shop, "/4");
	expect(other.exit).toBe(2);
	expect(other.text).toContain("only Claude's calls can be asked");
	const keyless = await why(shop, "/4/2", QUESTION, "");
	expect(keyless.exit).toBe(2);
	expect(keyless.text).toContain("GBENCH_ANTHROPIC_API_KEY");
	expect(keyless.next[0]).toContain("/4/2 ");
	expect((await why(shop, "/4/7")).text).toContain("has no call 7");
	expect((await why(shop, "/4", "")).next).toEqual([
		"gbench why <version>/<case> '<question>'",
	]);
	expect(asked).toHaveLength(0);
});

test("show, with a call: that call alone, what it was sent and what it answered; one that is not there, refused", async () => {
	const shop = await shopWithCalls([
		call("write", "a plan"),
		call("write", "thank you, late", {
			request: [
				{ role: "system", parts: [{ type: "text", text: "Be kind." }] },
				{ role: "user", parts: [{ type: "text", text: "When?" }] },
			],
		}),
	]);
	const name = shop.cases()[0];
	const show = (at: string) =>
		showExperiment(shop.context, {
			verb: "show",
			args: [`v1/${name}${at}`],
			flags: {},
			folder: shop.folder,
		});
	const second = show("/4/2");
	expect(second.text).toBe(
		[
			`v1/${name}/4`,
			"  call 2 write · claude-haiku-5-5 · in ? out ? · $0.010",
			"  sent",
			"    system: Be kind.",
			"    user: When?",
			"  answered",
			"    thank you, late",
		].join("\n"),
	);
	expect(second.next).toEqual([`gbench show v1/${name}/4`]);
	expect(show("/4/1").text).toContain('"content": "When does it arrive?"');
	const none = show("/4/3");
	expect(none.exit).toBe(2);
	expect(none.text).toContain("has no call 3: 2 model calls behind it");
	expect(show("/4").text).toContain("replay 4 of 4");
});
