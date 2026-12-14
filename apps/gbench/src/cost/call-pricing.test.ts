// A run's pricing (cost-cache#D3, #D22): the second tier over the threshold, × 1.1 for US-only inference, a write
// whose split was not reported priced as 5 min writes, an unknown model unpriced and named.
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DollarsByKind } from "@graph-bench/contracts";
import type { CallRecord, RunRow } from "../records";
import { callCostOf, runCostOf } from "./call-pricing";
import { type CostContext, costLensOf, dollarsByKindText } from "./cost-lens";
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

const partsSum = (dollars: {
	read: number;
	written: number;
	plain: number;
	output: number;
}) => dollars.read + dollars.written + dollars.plain + dollars.output;

test("a call's four parts, known answers on both price tiers, sum to its cost", () => {
	const tier1 = callCostOf(
		table,
		modelCall(
			["plan"],
			"claude-test",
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
			},
		),
	);
	expect(tier1.tier).toBe(1);
	expect(tier1.dollars?.read).toBeCloseTo(2e-4, 12);
	expect(tier1.dollars?.written).toBeCloseTo(6e-3, 12);
	expect(tier1.dollars?.plain).toBeCloseTo(1e-3, 12);
	expect(tier1.dollars?.output).toBeCloseTo(5e-4, 12);
	expect(partsSum(tier1.dollars as DollarsByKind)).toBe(tier1.cost as number);

	// tier 2 (input over 100,000), US-only: × 1.1 on every part
	const tier2 = callCostOf(
		table,
		modelCall(
			["think"],
			"claude-test",
			{ input_tokens: 120_000, output_tokens: 1_000 },
			{ inference_geo: "us" },
		),
	);
	expect(tier2.tier).toBe(2);
	expect(tier2.dollars?.read).toBe(0);
	expect(tier2.dollars?.written).toBe(0);
	expect(tier2.dollars?.plain).toBeCloseTo(0.264, 12);
	expect(tier2.dollars?.output).toBeCloseTo(0.011, 12);
	expect(partsSum(tier2.dollars as DollarsByKind)).toBe(tier2.cost as number);
});

test("a run's and a node's parts sum to their cost; one with no price carries none", () => {
	const cost = runCostOf(table, [
		modelCall(["a"], "claude-test", { input_tokens: 1_000, output_tokens: 10 }),
		modelCall(["a"], "claude-test", { input_tokens: 2_000, output_tokens: 20 }),
		modelCall(["b"], "not-a-model", { input_tokens: 10, output_tokens: 1 }),
	]);
	expect(cost.dollars?.plain).toBeCloseTo(3_000 / 1e6, 12);
	expect(cost.dollars?.output).toBeCloseTo(150 / 1e6, 12);
	expect(partsSum(cost.dollars as DollarsByKind)).toBeCloseTo(
		cost.cost as number,
		12,
	);
	const [a, b] = cost.perNode;
	expect(partsSum(a?.dollars as DollarsByKind)).toBeCloseTo(
		a?.cost as number,
		12,
	);
	expect(b?.cost).toBeNull();
	expect(b).not.toHaveProperty("dollars");
	const none = runCostOf(table, [
		modelCall(["b"], "not-a-model", { input_tokens: 10, output_tokens: 1 }),
	]);
	expect(none).not.toHaveProperty("dollars");
	expect(runCostOf(table, [])).not.toHaveProperty("dollars");
});

test("the lines print the parts as the plan shows them, and none for a run with no price", () => {
	const dollars = {
		read: 0,
		written: 0.00185,
		plain: 0.0000088,
		output: 0.000012,
	};
	expect(dollarsByKindText(dollars)).toBe(
		"cache read $0.00 · cache written $0.00185 · input, not cached $0.00000880 · output $0.0000120",
	);
	const context = { records: { project: { name: "p" } } } as CostContext;
	const run = { graphId: "g", name: "r" } as RunRow;
	const priced = runCostOf(table, [
		modelCall(["a"], "claude-test", { input_tokens: 1_000, output_tokens: 10 }),
	]);
	const lines = costLensOf(context, run, priced, []).text.split("\n");
	expect(lines.join("\n")).toContain(" · 1 call · ");
	expect(lines.filter((line) => line.includes("by kind:"))).toEqual([
		`by kind: ${dollarsByKindText(priced.dollars as DollarsByKind)}`,
		`  by kind: ${dollarsByKindText(priced.perNode[0]?.dollars as DollarsByKind)}`,
	]);
	const unpriced = runCostOf(table, [
		modelCall(["b"], "not-a-model", { input_tokens: 10, output_tokens: 1 }),
	]);
	expect(costLensOf(context, run, unpriced, []).text.includes("by kind")).toBe(
		false,
	);
});
