// FIX12 PRICE: the shipped table's cache prices per model family, as the platform's pricing page gives them (read
// 2026-12-18): a 5 min write 1.25x input, a 1 h write 2x, a read 0.1x, except 0.05x on Opus 5.5 and Sonnet 5.5 and
// 0.025x on Fable and Mythos 5.2 and 5.1; Haiku 5.5 dearer over 100,000 tokens. A 541-token 5 min write on Haiku 5.5 is
// $0.0000676: the price is right, the model is cheap.
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CallRecord } from "../../records";
import { callCostOf } from "./call-pricing";
import { priceTableOf } from "./price-table";

const shipped = priceTableOf(mkdtempSync(join(tmpdir(), "gbench-shipped-")));

/** $/MTok from the pricing page: input, 5 min write, 1 h write, read. */
const PAGE: Record<string, [number, number, number, number]> = {
	"claude-fable-5-2": [8, 10, 16, 0.2],
	"claude-fable-5-1": [10, 12.5, 20, 0.25],
	"claude-opus-5-5": [4, 5, 8, 0.2],
	"claude-opus-5": [5, 6.25, 10, 0.5],
	"claude-sonnet-5-5": [2, 2.5, 4, 0.1],
	"claude-sonnet-5": [2, 2.5, 4, 0.2],
	"claude-sonnet-4-6": [3, 3.75, 6, 0.3],
	"claude-haiku-5-5": [0.1, 0.125, 0.2, 0.01],
	"claude-haiku-4-5": [1, 1.25, 2, 0.1],
};

const MTOK = 1_000_000;

/** One call that only wrote 5 min, only wrote 1 h, or only read `tokens` of cache. */
const cacheCall = (
	model: string,
	kind: "write_5m" | "write_1h" | "cache_read",
	tokens: number,
): CallRecord =>
	({
		kind: "model",
		node: "n",
		path: ["n"],
		step: 1,
		model,
		state: "ended",
		source: "live",
		usage: {
			input_tokens: tokens,
			output_tokens: 0,
			input_token_details:
				kind === "cache_read"
					? { cache_read: tokens, cache_creation: 0 }
					: { cache_read: 0, cache_creation: tokens },
		},
		responseUsage: {
			cache_creation: {
				ephemeral_5m_input_tokens: kind === "write_5m" ? tokens : 0,
				ephemeral_1h_input_tokens: kind === "write_1h" ? tokens : 0,
			},
			inference_geo: "global",
		},
	}) as unknown as CallRecord;

for (const [model, [, write5m, write1h, read]] of Object.entries(PAGE))
	test(`${model}: a 5 min write, a 1 h write and a read priced as the pricing page says`, () => {
		const dollars = (kind: "write_5m" | "write_1h" | "cache_read") =>
			callCostOf(shipped, cacheCall(model, kind, 10_000)).cost;
		expect(dollars("write_5m")).toBeCloseTo((10_000 * write5m) / MTOK, 12);
		expect(dollars("write_1h")).toBeCloseTo((10_000 * write1h) / MTOK, 12);
		expect(dollars("cache_read")).toBeCloseTo((10_000 * read) / MTOK, 12);
	});

test("the reported 541-token write on Haiku 5.5: $0.000067625 at 5 min, $0.0001082 at 1 h", () => {
	expect(
		callCostOf(shipped, cacheCall("claude-haiku-5-5", "write_5m", 541)).cost,
	).toBeCloseTo(0.000067625, 12);
	expect(
		callCostOf(shipped, cacheCall("claude-haiku-5-5", "write_1h", 541)).cost,
	).toBeCloseTo(0.0001082, 12);
});
