// 21 calls whose right answer is known, their usage from a small model of Anthropic's cache (findings#F5).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CallCreation, Records } from "../../records";
import { CacheReading } from ".";

/** `text` or `text|5m`: a block, marked when it has a ttl; the first is the system block. */
interface Sent {
	/** The parallel copy of the outer node the stream named (a new run); absent for an old run. */
	copy?: string;
	at: number; // s
	answers?: number; // s until first content
	node?: string;
	thread?: string;
	run?: string;
	model?: string;
	blocks: string[];
	tools?: string; // a tool set the bench does not hash
	stream?: boolean; // markers not visible
	outside?: boolean;
	/** Not streamed: no first content recorded, only its end. */
	whole?: boolean;
	step?: number;
}
const TOKENS = 2000;
const MIN = 60;

/** Anthropic's rule: an entry exists at a marker once its writer began answering, lives its ttl from its last use. */
function usagesOf(sent: Sent[]) {
	const held: { key: string; ready: number; until: number; ttl: number }[] = [];
	return sent.map((call) => {
		const texts = call.blocks.map((b) => b.split("|")[0]);
		const keyAt = (i: number) =>
			JSON.stringify([
				call.model ?? "claude-haiku-5-5",
				call.tools ?? "",
				...texts.slice(0, i + 1),
			]);
		const marks = call.blocks.flatMap((b, i) => {
			const ttl = b.split("|")[1];
			return ttl ? [{ i, ttl: ttl === "1h" ? 3600 : 300 }] : [];
		});
		let hit = -1;
		for (const { i } of marks)
			for (let back = i; back >= 0 && back > i - 20; back--) {
				const entry = held.find(
					(e) =>
						e.key === keyAt(back) && e.ready <= call.at && e.until >= call.at,
				);
				if (entry && back > hit) {
					hit = back;
					entry.until = call.at + entry.ttl;
				}
			}
		const last = marks.at(-1)?.i ?? -1;
		for (const { i, ttl } of marks)
			if (i > hit)
				held.push({
					key: keyAt(i),
					ready: call.at + (call.answers ?? 1),
					until: call.at + ttl,
					ttl,
				});
		return {
			read: (hit + 1) * TOKENS,
			written: Math.max(0, last - hit) * TOKENS,
			plain: (texts.length - 1 - Math.max(last, hit)) * TOKENS,
		};
	});
}

function answersOf(sent: Sent[], given?: ReturnType<typeof usagesOf>) {
	const home = mkdtempSync(join(tmpdir(), "gbench-spike-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	const t0 = Date.parse("2026-12-01T10:00:00Z");
	const runs = new Map<string, number>();
	const usages = given ?? usagesOf(sent);
	sent.forEach((call, i) => {
		const name = call.run ?? "r1";
		if (!runs.has(name)) {
			runs.set(name, 0);
			records.runs.create({
				graphId: "g",
				name,
				threadId: call.thread ?? name,
				runId: name,
				startedBy: call.outside ? "other" : "graph-bench",
				byBench: !call.outside,
				worktree: "",
				commit: "",
				status: "success",
				startedAt: new Date(t0).toISOString(),
			});
		}
		const n = (runs.get(name) ?? 0) + 1;
		runs.set(name, n);
		const usage = usages[i] as { read: number; written: number; plain: number };
		const part = (b: string) => {
			const [text, ttl] = b.split("|");
			return {
				type: "text",
				text: (text ?? "").padEnd(40, "."),
				...(ttl && !call.stream
					? { cacheControl: { type: "ephemeral", ttl } }
					: {}),
			};
		};
		records.calls.add({ graphId: "g", name }, {
			kind: "model",
			n,
			lcRunId: `${name}-${n}`,
			node: call.node ?? "chat",
			path: [call.node ?? "chat"],
			step: call.step ?? n,
			model: call.model ?? "claude-haiku-5-5",
			provider: "anthropic",
			params: call.copy ? { copyId: call.copy } : {},
			context: [
				{ role: "system", parts: [part(call.blocks[0] as string)] },
				...call.blocks
					.slice(1)
					.map((b) => ({ role: "user", parts: [part(b)] })),
			],
			response: {
				role: "assistant",
				parts: [{ type: "text", text: "ok" }],
				stopReason: "end_turn",
			},
			usage: {
				input_tokens: usage.plain + usage.read + usage.written,
				output_tokens: 5,
				total_tokens: 0,
				input_token_details: {
					cache_read: usage.read,
					cache_creation: 0,
					ephemeral_5m_input_tokens: usage.written,
					ephemeral_1h_input_tokens: 0,
				},
			},
			responseUsage: {
				cache_creation: {
					ephemeral_5m_input_tokens: usage.written,
					ephemeral_1h_input_tokens: 0,
				},
				input_tokens: usage.plain,
				output_tokens: 5,
				cache_read_input_tokens: usage.read,
				cache_creation_input_tokens: usage.written,
			},
			sentMs: call.at * 1000,
			...(call.whole
				? {}
				: { firstContentMs: (call.at + (call.answers ?? 1)) * 1000 }),
			endedMs: (call.at + (call.answers ?? 1) + 1) * 1000,
			state: "ended",
			source: "live",
		} as unknown as CallCreation);
	});
	const groups: string[] = [];
	const twice: number[] = [];
	const calls = [...runs.keys()].flatMap((name) => {
		const run = records.runs.get({ graphId: "g", name });
		if (!run) throw new Error(name);
		const cache = CacheReading.ofRun({ records }, run);
		if (name === [...runs.keys()][0])
			for (const group of cache.doubleWrites) {
				groups.push(group.calls.join("+"));
				twice.push(group.writtenTwice);
			}
		return cache.calls.map((call) => ({
			id: `${name}/${Number(call.call)}`,
			read: call.read,
			written: call.written,
			outcome: call.outcome,
			cause: call.cause,
			at: call.changedBlock ?? null,
			missed: call.missed ?? 0,
			expired: call.expired ?? 0,
			isEstimate: call.missedIsEstimate ?? false,
			from: call.missedFrom ?? null,
		}));
	});
	const last = records.runs.get({ graphId: "g", name: "r1" });
	return {
		calls,
		groups,
		twice,
		expired: last && CacheReading.ofRun({ records }, last).expired,
	};
}

const FIRST = "first write of this prefix";
const CHANGED = "an earlier block changed";
const EXPIRED = "the prefix expired";
const DOUBLE = "a parallel call wrote the same prefix";

interface Case {
	name: string;
	sent: Sent[];
	given?: { read: number; written: number; plain: number }[];
	/** Per judged call: its right cause; `at`, the block reading stopped at; `missed`, the tokens an earlier call had cached. */
	right: Record<
		string,
		{
			cause: string | null;
			at?: string;
			missed?: number;
			expired?: number;
			isEstimate?: boolean;
			from?: string;
		}
	>;
	groups?: string[];
	twice?: number[];
}
/** Two calls ten seconds apart, the block after the system changed; what follows it, then and now. */
const changedThen = (
	name: string,
	before: string[],
	after: string[],
	right: { missed: number; isEstimate: boolean },
): Case => ({
	name: `a changed block, ${name}`,
	sent: [before, after].map((rest, i) => ({
		at: i * 10,
		blocks: ["S|5m", `docs${i}`, ...rest],
	})),
	right: {
		"r1/2": {
			cause: CHANGED,
			at: "messages[0].content[0]",
			from: "g/r1/0001",
			...right,
		},
	},
});
const CASES: Case[] = [
	changedThen("new text after it: nothing missed", ["a|5m"], ["b|5m"], {
		missed: 0,
		isEstimate: false,
	}),
	changedThen("the same text after it", ["a", "b|5m"], ["a", "b|5m"], {
		missed: 2 * TOKENS,
		isEstimate: true,
	}),
	changedThen("half of the text after it", ["a", "b|5m"], ["a", "c|5m"], {
		missed: TOKENS,
		isEstimate: true,
	}),
	{
		name: "a changed block, the same text after it, the earlier call's cache over",
		sent: [
			{ at: 0, blocks: ["docs0", "a|5m"] },
			{ at: 400, blocks: ["docs1", "a|5m"] },
		],
		right: { "r1/2": { cause: CHANGED, at: "system[0]", missed: 0 } },
	},
	{
		name: "a prefix over for more than an hour: no lifetime would have kept it",
		sent: [
			{ at: 0, blocks: ["S|5m"] },
			{ at: 600, blocks: ["S|5m"] },
			{ at: 4300, blocks: ["S|5m"] },
		],
		right: {
			"r1/2": { cause: EXPIRED, missed: 0, expired: TOKENS },
			"r1/3": { cause: EXPIRED, missed: 0, expired: 0 },
		},
	},
	{
		name: "conversation grows by a message",
		sent: [
			{ at: 0, blocks: ["S|5m", "a|5m"] },
			{ at: 10, blocks: ["S|5m", "a", "b|5m"] },
			{ at: 20, blocks: ["S|5m", "a", "b", "c|5m"] },
		],
		right: { "r1/2": { cause: FIRST }, "r1/3": { cause: FIRST } },
		groups: [],
	},
	{
		name: "a middle block changed, same node and thread",
		sent: [
			{ at: 0, blocks: ["S|5m", "docs1|5m", "q"] },
			{ at: 10, blocks: ["S|5m", "docs2|5m", "q"] },
		],
		right: { "r1/2": { cause: CHANGED, at: "messages[0].content[0]" } },
		groups: [],
	},
	{
		name: "a middle block changed, in another run (new thread)",
		sent: [
			{ at: 0, blocks: ["S|5m", "docs1|5m", "q"] },
			{ at: 10, run: "r2", blocks: ["S|5m", "docs2|5m", "q"] },
		],
		right: { "r2/1": { cause: FIRST } },
		groups: [],
	},
	{
		name: "another node shares the system block only",
		sent: [
			{ at: 0, node: "plan", blocks: ["S|5m", "plan|5m"] },
			{ at: 10, node: "draft", blocks: ["S|5m", "draft|5m"] },
		],
		right: { "r1/2": { cause: FIRST } },
		groups: [],
	},
	{
		name: "1 h system alive, 5 min history expired, same history",
		sent: [
			{ at: 0, blocks: ["S|1h", "a|5m"] },
			{ at: 10 * MIN, blocks: ["S|1h", "a|5m"] },
		],
		right: { "r1/2": { cause: EXPIRED } },
		groups: [],
	},
	{
		name: "1 h system alive, 5 min history expired, history grew",
		sent: [
			{ at: 0, blocks: ["S|1h", "a|5m"] },
			{ at: 10 * MIN, blocks: ["S|1h", "a", "b|5m"] },
		],
		right: { "r1/2": { cause: EXPIRED } },
		groups: [],
	},
	{
		name: "everything expired, history grew",
		sent: [
			{ at: 0, blocks: ["S|5m", "a|5m"] },
			{ at: 10 * MIN, blocks: ["S|5m", "a", "b|5m"] },
		],
		right: { "r1/2": { cause: EXPIRED } },
		groups: [],
	},
	{
		name: "the marker moved forward, nothing changed",
		sent: [
			{ at: 0, blocks: ["S|5m", "a", "b"] },
			{ at: 10, blocks: ["S", "a", "b|5m"] },
		],
		right: { "r1/2": { cause: FIRST } },
		groups: [],
	},
	{
		name: "parallel, shared part read, SAME later part written",
		sent: [
			{ at: 0, node: "plan", blocks: ["S|5m", "x"] },
			...[10, 10.1, 10.2].map((at) => ({
				at,
				answers: 2,
				node: "draft",
				blocks: ["S|5m", "docs|5m", `q${at}`],
			})),
		],
		right: {
			"r1/2": { cause: FIRST },
			"r1/3": { cause: DOUBLE },
			"r1/4": { cause: DOUBLE },
		},
		groups: ["0002+0003+0004"],
		twice: [4000],
	},
	{
		name: "parallel, shared part read, DIFFERENT later parts written",
		sent: [
			{ at: 0, node: "plan", blocks: ["S|5m", "x"] },
			...[10, 10.1, 10.2].map((at) => ({
				at,
				answers: 2,
				step: 2,
				node: "draft",
				blocks: ["S|5m", `own${at}|5m`],
			})),
		],
		right: {
			"r1/2": { cause: FIRST },
			"r1/3": { cause: FIRST },
			"r1/4": { cause: FIRST },
		},
		groups: [],
	},
	{
		name: "fan-out workers one after the other, each its own item",
		sent: [0, 10, 20].map((at) => ({
			at,
			step: 2,
			node: "worker",
			blocks: ["S|5m", `item${at}|5m`],
		})),
		right: { "r1/2": { cause: FIRST }, "r1/3": { cause: FIRST } },
		groups: [],
	},
	{
		name: "parallel, nothing read, shared part written twice, different tails",
		sent: [10, 10.1].map((at) => ({
			at,
			answers: 2,
			node: "draft",
			blocks: ["S|5m", `own${at}|5m`],
		})),
		right: { "r1/1": { cause: FIRST }, "r1/2": { cause: DOUBLE } },
		groups: ["0001+0002"],
		twice: [2000],
	},
	{
		name: "parallel, same prefix, markers at different places",
		sent: [
			{ at: 10, answers: 2, node: "x", blocks: ["S|5m", "docs|5m"] },
			{ at: 10.1, answers: 2, node: "y", blocks: ["S", "docs|5m"] },
		],
		right: { "r1/1": { cause: FIRST }, "r1/2": { cause: DOUBLE } },
		groups: ["0001+0002"],
		twice: [4000],
	},
	{
		name: "not streamed, sent again after it expired",
		sent: [
			{ at: 0, whole: true, blocks: ["S|5m", "a|5m"] },
			{ at: 10 * MIN, whole: true, blocks: ["S|5m", "a|5m"] },
		],
		right: { "r1/2": { cause: EXPIRED } },
		groups: [],
	},
	{
		name: "parallel and not streamed, same prefix",
		sent: [
			{ at: 0, answers: 3, whole: true, node: "x", blocks: ["S|5m", "q1"] },
			{ at: 0.1, answers: 3, whole: true, node: "x", blocks: ["S|5m", "q2"] },
		],
		right: { "r1/2": { cause: DOUBLE } },
		groups: ["0001+0002"],
		twice: [2000],
	},
	{
		name: "the whole history changed after the system block, and a parallel reader",
		sent: [
			{ at: 0, blocks: ["S|5m", "a|5m", "b|5m"] },
			{ at: 10, blocks: ["S|5m", "a2|5m", "b|5m"] },
			{ at: 10.1, node: "y", blocks: ["S|5m", "z"] },
		],
		right: {
			"r1/2": { cause: CHANGED, at: "messages[0].content[0]" },
			"r1/3": { cause: null },
		},
		groups: [],
	},
	{
		name: "another model, same prompt",
		sent: [
			{ at: 0, blocks: ["S|5m", "a|5m"] },
			{ at: 10, model: "claude-opus-5-5", blocks: ["S|5m", "a|5m"] },
		],
		right: { "r1/2": { cause: FIRST } },
		groups: [],
	},
	{
		name: "the tools changed (not in the bench's blocks)",
		sent: [
			{ at: 0, tools: "t1", blocks: ["S|5m", "a|5m"] },
			{ at: 10, tools: "t2", blocks: ["S|5m", "a|5m"] },
		],
		right: { "r1/2": { cause: "unexplained" } },
		groups: [],
	},
	{
		name: "markers not visible in the stream, part read",
		sent: [
			{ at: 0, stream: true, blocks: ["S|5m", "a|5m"] },
			{ at: 10, stream: true, blocks: ["S|5m", "a", "b|5m"] },
		],
		right: { "r1/2": { cause: "markers set below LangChain: not visible" } },
		groups: [],
	},
	{
		name: "parallel, read a part no recorded call wrote, different endings",
		given: [
			{ read: 2000, written: 2000, plain: 0 },
			{ read: 2000, written: 2000, plain: 0 },
		],
		sent: [10, 10.1].map((at) => ({
			at,
			answers: 2,
			step: 2,
			node: "draft",
			blocks: ["S|5m", `own${at}|5m`],
		})),
		right: { "r1/1": { cause: FIRST }, "r1/2": { cause: FIRST } },
		groups: [],
	},
	{
		name: "a run the bench did not follow",
		sent: [
			{ at: 0, outside: true, blocks: ["S|5m", "a|5m"] },
			{ at: 10, outside: true, blocks: ["S|5m", "a", "b|5m"] },
		],
		right: { "r1/2": { cause: null } },
		groups: [],
	},
	{
		name: "24: a node in a subgraph, its system prompt edited between two runs of the thread, each run with its own copy ids",
		sent: [
			{
				at: 0,
				thread: "t",
				node: "scout",
				copy: "a",
				blocks: ["S|5m", "docs1|5m", "q"],
			},
			{
				at: 10,
				thread: "t",
				run: "r2",
				node: "scout",
				copy: "b",
				blocks: ["S|5m", "docs2|5m", "q"],
			},
		],
		right: { "r2/1": { cause: CHANGED, at: "messages[0].content[0]" } },
		groups: [],
	},
	...[true, false].flatMap((ids): Case[] => {
		const loop = (
			copy: "a" | "b",
			at: number,
			step: number,
			blocks: string[],
		) => ({
			at,
			step,
			node: "scout",
			blocks,
			...(ids ? { copy } : {}),
		});
		const how = ids ? "with the copies' ids" : "without ids";
		const unsure = ids ? FIRST : "unexplained";
		return [
			{
				name: `22: two parallel loops of one node, three turns each, interleaved at different steps, ${how}`,
				sent: [
					loop("a", 0, 3, ["S|5m", "qA|5m"]),
					loop("b", 10, 4, ["S|5m", "qB|5m"]),
					loop("a", 20, 5, ["S|5m", "qA", "a1|5m"]),
					loop("b", 30, 6, ["S|5m", "qB", "b1|5m"]),
					loop("a", 40, 7, ["S|5m", "qA", "a1", "a2|5m"]),
					loop("b", 50, 8, ["S|5m", "qB", "b1", "b2|5m"]),
				],
				right: {
					// the second loop's first turn: a first write with ids, a guess without
					"r1/2": { cause: unsure },
					...Object.fromEntries(
						[3, 4, 5, 6].map((n) => [`r1/${n}`, { cause: FIRST }]),
					),
				},
				groups: [],
			},
			{
				name: `22: the same loops, one's second turn truly changed its first message, ${how}`,
				sent: [
					loop("a", 0, 3, ["S|5m", "qA|5m"]),
					loop("b", 10, 4, ["S|5m", "qB|5m"]),
					loop("a", 20, 5, ["S|5m", "qA", "a1|5m"]),
					loop("b", 30, 6, ["S|5m", "qB2", "b1|5m"]),
				],
				right: {
					"r1/3": { cause: FIRST },
					"r1/4": ids
						? { cause: CHANGED, at: "messages[0].content[0]" }
						: { cause: "unexplained" },
				},
				groups: [],
			},
			{
				name: `23: a loop that starts after the other has gone on, its first turn, ${how}`,
				sent: [
					loop("a", 0, 3, ["S|5m", "qA|5m"]),
					loop("a", 10, 5, ["S|5m", "qA", "a1|5m"]),
					loop("b", 20, 6, ["S|5m", "qB|5m"]),
					loop("a", 30, 7, ["S|5m", "qA", "a1", "a2|5m"]),
				],
				right: {
					"r1/3": { cause: unsure },
					"r1/2": { cause: FIRST },
					"r1/4": { cause: FIRST },
				},
				groups: [],
			},
		];
	}),
];

test("what a 1 h cache would have saved: the reads it would have given, less the dearer write of each beginning", () => {
	// Haiku 5.5, a million tokens: written 0.125 for 5 min, 0.2 for 1 h, read 0.01
	const million = 1_000_000;
	const again = answersOf([
		{ at: 0, blocks: ["S|5m"] },
		{ at: 600, blocks: ["S|5m"] },
		{ at: 1200, blocks: ["S|5m"] },
	]);
	expect(again.expired?.tokens).toBe(2 * TOKENS);
	expect(again.expired?.saved).toBeCloseTo(
		(2 * TOKENS * (0.125 - 0.01) - TOKENS * (0.2 - 0.125)) / million,
		12,
	);
	// written by three more that never came back to it: the 1 h write is paid by all of them
	const seldom = answersOf([
		{ at: 0, blocks: ["S|5m", "a|5m"] },
		{ at: 0.1, blocks: ["S|5m", "b|5m"] },
		{ at: 0.2, blocks: ["S|5m", "c|5m"] },
		{ at: 600, blocks: ["S|5m", "d|5m"] },
	]);
	expect(seldom.expired?.tokens).toBe(TOKENS);
	expect(seldom.expired?.saved).toBeLessThan(0);
});

for (const each of CASES)
	test(each.name, () => {
		const got = answersOf(each.sent, each.given);
		for (const [id, right] of Object.entries(each.right)) {
			const call = got.calls.find((c) => c.id === id);
			expect(`${id} ${call?.cause}`).toBe(`${id} ${right.cause}`);
			expect(call).toMatchObject(right);
		}
		if (each.groups) expect(got.groups).toEqual(each.groups);
		if (each.twice) expect(got.twice).toEqual(each.twice);
	});
