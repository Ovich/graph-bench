// A bench and a Messages API of our own for the tests of a tag sent, finished and read as one: the API counts every
// request it gets by the lab that sent it, and answers as the test says, when the test says.
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VerbAnswer, VerbRequest } from "@graph-bench/contracts";
import { compareVerb, confirmVerb } from "../compare";
import { decideVerb, experimentVerb, humanVerb } from "../experiment";
import { labVerb, resendVerb } from "../lab";
import { Records } from "../records";
import { asRecordedCall } from "../records/recorded-fixture";
import { ratesVerb } from "./rates-verb";
import { showVerb } from "./run-show";

const EVENTS = (text: string) => [
	{
		type: "message_start",
		message: { usage: { input_tokens: 10, output_tokens: 1 } },
	},
	{
		type: "content_block_start",
		index: 0,
		content_block: { type: "text", text: "" },
	},
	{
		type: "content_block_delta",
		index: 0,
		delta: { type: "text_delta", text },
	},
	{ type: "content_block_stop", index: 0 },
	{
		type: "message_delta",
		delta: { stop_reason: "end_turn" },
		usage: { output_tokens: 5 },
	},
	{ type: "message_stop" },
];
const sse = (events: object[]) =>
	events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");

export const answered = (text = "ok") => new Response(sse(EVENTS(text)));
export const refusal = (status: number, retryAfter?: number) =>
	new Response(
		JSON.stringify({ error: { type: `error_${status}`, message: "refused" } }),
		{
			status,
			headers:
				retryAfter === undefined ? {} : { "retry-after": String(retryAfter) },
		},
	);
/** An answer that begins, then the connection is dropped. */
export const halfAnswered = () =>
	new Response(
		new ReadableStream({
			start(controller) {
				controller.enqueue(
					new TextEncoder().encode(sse(EVENTS("half").slice(0, 3))),
				);
				setTimeout(() => controller.error(new Error("dropped")), 20);
			},
		}),
	);

type Reply = (
	lab: string,
	nth: number,
	system?: string,
) => Response | Promise<Response>;

export interface TagBench {
	context: Record<string, unknown> & {
		records: ReturnType<typeof Records.open>;
	};
	/** Requests received, by lab. */
	asked: Map<string, number>;
	total: () => number;
	/** The most requests open at once since the last reset. */
	mostOpen: () => number;
	reply: (next: Reply) => void;
	lab: (
		name: string,
		tag?: string,
		text?: string,
		system?: string,
		/** False: kept as the imported request it is, not standing in for a recorded call (a lab no experiment takes as a case). */
		recorded?: boolean,
	) => Promise<VerbAnswer>;
	labOn: (variant: string, name: string) => Promise<VerbAnswer>;
	resend: (
		flags: Record<string, string | boolean>,
		args?: string[],
	) => Promise<VerbAnswer>;
	show: (
		address: string,
		flags?: Record<string, string | boolean>,
	) => Promise<VerbAnswer>;
	rates: (flags: Record<string, string>) => Promise<VerbAnswer>;
	experiment: (
		budget: number,
		involve?: string,
		good?: unknown,
		more?: Record<string, unknown>,
	) => Promise<VerbAnswer>;
	compare: (
		args: string[],
		flags?: Record<string, string | boolean>,
		inputText?: string,
	) => Promise<VerbAnswer>;
	confirm: (
		args: string[],
		flags?: Record<string, string | boolean>,
	) => Promise<VerbAnswer>;
	human: (args: string[], answer?: string) => Promise<VerbAnswer>;
	decide: (
		args: string[],
		flags?: Record<string, string | boolean>,
	) => Promise<VerbAnswer>;
	experimentVerb: (
		flags: Record<string, string | boolean>,
		inputText?: string,
		args?: string[],
	) => Promise<VerbAnswer>;
	/** The same records after the bench stopped and started: its memory gone, what it was sending cut. */
	restarted: () => void;
	answeredOf: (variant: string) => number;
	end: () => void;
}

export function tagBench(
	options: { boundMs?: number; answerMs?: number; model?: string } = {},
): TagBench {
	const home = mkdtempSync(join(tmpdir(), "gbench-tag-unit-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date();
	const asked = new Map<string, number>();
	let open = 0;
	let most = 0;
	let reply: Reply = async () => {
		await Bun.sleep(options.answerMs ?? 5);
		return answered();
	};
	const server = Bun.serve({
		port: 0,
		idleTimeout: 60,
		fetch: async (request) => {
			const sent = (await request.json()) as {
				messages: { content: string | { text: string }[] }[];
				system?: string | { text: string }[];
			};
			const { system } = sent;
			const said = sent.messages[0]?.content;
			const lab =
				(typeof said === "string" ? said : said?.[0]?.text)?.split(" ")[0] ??
				"";
			const nth = (asked.get(lab) ?? 0) + 1;
			asked.set(lab, nth);
			open++;
			most = Math.max(most, open);
			try {
				return await reply(
					lab,
					nth,
					typeof system === "string" ? system : system?.[0]?.text,
				);
			} finally {
				open--;
			}
		},
	});
	const contextOf = () => ({
		folder,
		clock,
		authHeader: undefined,
		records: Records.open(folder, { home, clock }),
		...(options.boundMs === undefined ? {} : { boundMs: options.boundMs }),
	});
	let context = contextOf();
	const request = (
		verb: string,
		args: string[],
		flags: Record<string, string | boolean>,
		inputText?: string,
	) =>
		({
			verb,
			args,
			flags,
			folder,
			...(inputText === undefined ? {} : { inputText }),
			send: { apiKey: "stub-not-a-key", baseUrl: server.url.href },
		}) as VerbRequest;
	return {
		get context() {
			return context;
		},
		asked,
		total: () => [...asked.values()].reduce((sum, n) => sum + n, 0),
		mostOpen: () => most,
		reply: (next) => {
			reply = next;
		},
		lab: async (name, tag = "t", text = "", system, recorded = true) => {
			const answer = await labVerb(
				context,
				request(
					"lab",
					[],
					{ "from-request": `${name}.json`, as: name, tag },
					JSON.stringify({
						model: options.model ?? "claude-haiku-5-5",
						max_tokens: 100,
						...(system ? { system } : {}),
						messages: [{ role: "user", content: `${name} ${text}` }],
					}),
				),
			);
			if (recorded && answer.exit === 0) asRecordedCall(home, folder, name);
			return answer;
		},
		labOn: (variant, name) =>
			labVerb(context, request("lab", [variant], { as: name })),
		resend: (flags, args = []) =>
			resendVerb(context, request("resend", args, flags)),
		show: (address, flags = {}) =>
			showVerb(context, request("show", [address], flags)),
		rates: (flags) => ratesVerb(context, request("rates", [], flags)),
		compare: (args, flags = {}, inputText) =>
			compareVerb(context, request("compare", args, flags, inputText)),
		confirm: (args, flags = {}) =>
			confirmVerb(context, request("confirm", args, flags)),
		human: (args, answer) =>
			humanVerb(context, request("human", args, answer ? { answer } : {})),
		decide: (args, flags = {}) =>
			decideVerb(context, request("decide", args, flags)),
		experiment: (budget, involve = "at-end", good = "holds", more = {}) => {
			// the cases are named by a lab recorded first: one of its own, outside what the tests send
			if (!context.records.labs.get("w")) {
				mkdirSync(join(folder, "w"), { recursive: true });
				context.records.labs.create({
					name: "w",
					source: { from: "new" },
					folder: join(folder, "w"),
				});
				asRecordedCall(home, folder, "w");
			}
			return experimentVerb(
				context,
				request(
					"experiment",
					["does it hold?"],
					{ agreed: "go" },
					JSON.stringify({
						good,
						read: ["response.text"],
						cases: "w",
						self_check: false,
						budget,
						involve,
						peers: [],
						...more,
					}),
				),
			);
		},
		experimentVerb: (flags, inputText, args = []) =>
			experimentVerb(context, request("experiment", args, flags, inputText)),
		restarted: () => {
			context = contextOf();
			context.records.tries.cutSending();
		},
		answeredOf: (variant) =>
			context.records.tries
				.ofVariant(variant)
				.filter((each) => each.kind === "try" && each.status === "answered")
				.length,
		end: () => {
			server.stop(true);
		},
	} as TagBench;
}

export const labNames = (count: number, prefix = "c") =>
	Array.from({ length: count }, (_, at) => `${prefix}${at}x`);

/** A promise the test settles. */
export function gate() {
	let open: () => void = () => {};
	const opened = new Promise<void>((resolve) => {
		open = resolve;
	});
	return { open, opened };
}
