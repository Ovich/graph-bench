// A run's pricing (cost-cache#D3, #D22): the second tier over the threshold, × 1.1 for US-only inference, a write
// whose split was not reported priced as 5 min writes, an unknown model unpriced and named.
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CallRecord } from "../records";
import { runCostOf } from "./call-pricing";
import { priceTableOf } from "./price-table";

const table = priceTableOf(mkdtempSync(join(tmpdir(), "gbench-prices-")), {
	read: "2026-12-04",
	source: "test",
	models: {
		"claude-test": {
			input: 1,
			output: 5,
			cache_read: 0.1,
			write_5m: 1.25,
			write_1h: 2,
			tier2: {
				over: 100_000,
				input: 2,
				output: 10,
				cache_read: 0.2,
				write_5m: 2.5,
				write_1h: 4,
			},
		},
	},
});

let seq = 0;
function modelCall(
	path: string[],
	model: string,
	usage: Record<string, unknown>,
	provider: Record<string, unknown> | null = null,
): CallRecord {
	seq++;
	return {
		seq,
		n: seq,
		kind: "model",
		node: path.at(-1) ?? "",
		path,
		step: 1,
		model,
		usage,
		...(provider ? { responseUsage: provider } : {}),
		state: "ended",
		source: "live",
	};
}

test("a run is priced per call by its tier and its geo, costliest node first, an unknown model unpriced", () => {
	const calls = [
		// tier 1, global: 1,000 plain + 2,000 read + 1h 3,000 written + 100 out
		modelCall(
			["plan"],
			"claude-test-20261001",
			{
				input_tokens: 6_000,
				output_tokens: 100,
				input_token_details: { cache_read: 2_000, cache_creation: 3_000 },
			},
			{
				cache_creation: {
					ephemeral_5m_input_tokens: 0,
					ephemeral_1h_input_tokens: 3_000,
				},
				inference_geo: "global",
			},
		),
		// tier 2 (input over 100,000), US-only: 120,000 plain + 1,000 out
		modelCall(
			["research", "think"],
			"claude-test",
			{ input_tokens: 120_000, output_tokens: 1_000 },
			{ inference_geo: "us" },
		),
		// a streamed write with no split: priced as 5 min writes
		modelCall(["write"], "claude-test", {
			input_tokens: 2_000,
			output_tokens: 0,
			input_token_details: { cache_creation: 2_000, cache_read: 0 },
		}),
		modelCall(["write"], "not-a-model", { input_tokens: 10, output_tokens: 1 }),
	];
	const cost = runCostOf(table, calls);
	const plan = (1_000 * 1 + 2_000 * 0.1 + 3_000 * 2 + 100 * 5) / 1e6;
	const think = ((120_000 * 2 + 1_000 * 10) / 1e6) * 1.1;
	const write = (2_000 * 1.25) / 1e6;
	expect(cost.cost).toBeCloseTo(plan + think + write, 10);
	expect(cost.notPriced).toBe(1);
	expect(cost.perNode.map((node) => node.path.join("/"))).toEqual([
		"research/think",
		"plan",
		"write",
	]);
	expect(cost.readShare).toBeCloseTo(2_000 / 128_010, 10);
});

test("a run with no call costs 0; one whose calls are all unpriced has no cost", () => {
	expect(runCostOf(table, []).cost).toBe(0);
	expect(
		runCostOf(table, [
			modelCall(["agent"], "not-a-model", {
				input_tokens: 5,
				output_tokens: 1,
			}),
		]).cost,
	).toBeNull();
});
