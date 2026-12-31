// `show --cache` in words (findings#F5, #F7, #2.7): data, no advice; the same words as the page.
import { expect, test } from "bun:test";
import type { CacheCall, CacheRun } from "@graph-bench/contracts";
import type { RunRow } from "../../records";
import { cacheLensOf } from "./cache-lens";

const context = {
	records: { project: { name: "p" } },
} as unknown as Parameters<typeof cacheLensOf>[0];
const run = { graphId: "g", name: "r1" } as RunRow;

const callOf = (over: Partial<CacheCall>): CacheCall => ({
	call: "0001",
	path: ["draft"],
	state: "ended",
	outcome: "written",
	cause: null,
	input: 100,
	read: 0,
	written: 100,
	plain: 0,
	blocks: [],
	markers: [],
	timing: null,
	cost: { cost: 0.0085 } as CacheCall["cost"],
	split: "not reported",
	...over,
});

const cacheOf = (over: Partial<CacheRun>): CacheRun => ({
	share: 0,
	read: 0,
	written: 100,
	plain: 0,
	cost: 0.0085,
	saved: 0,
	onWrites: 0,
	followedLive: true,
	calls: [],
	doubleWrites: [],
	rulesBroken: [],
	...over,
});

const textOf = (cache: CacheRun) => cacheLensOf(context, run, cache).text;

test("a double write says what the calls wrote in common, and gives no advice", () => {
	const text = textOf(
		cacheOf({
			doubleWrites: [
				{
					calls: ["0002", "0003"],
					addresses: [],
					prefixTokens: 3422,
					writtenTwice: 3422,
					cost: 0.000433,
				},
				{
					calls: ["0004", "0005", "0006"],
					addresses: [],
					prefixTokens: 900,
					writtenTwice: 1800,
					cost: null,
					approximate: true,
				},
			],
		}),
	);
	expect(text).toContain(
		"double write: 0002, 0003 both wrote the same 3422 tokens · 3422 written twice · $0.00043",
	);
	expect(text).toContain(
		"double write: 0004, 0005, 0006 all wrote the same ≈ 900 tokens · ≈ 1800 written twice · — (no price)",
	);
	expect(text).not.toContain("fix");
});

test("a call that changed an earlier block names it; an input neither read nor written is `not cached`", () => {
	const text = textOf(
		cacheOf({
			calls: [
				callOf({
					call: "0005",
					cause: "an earlier block changed",
					changedBlock: "system[1]",
					written: 6800,
				}),
				callOf({
					call: "0006",
					outcome: "plain",
					cause: "no marker",
					plain: 50,
					written: 0,
				}),
			],
		}),
	);
	expect(text).toContain(
		"0005  draft  written 6800  cause: an earlier block changed: system[1]",
	);
	expect(text).toContain("0006  draft  not cached 50");
	expect(text).toContain("not cached 0");
	expect(text).not.toContain("plain");
});

test("the headline says what the cache saved net, or cost more than none; nothing at zero", () => {
	expect(textOf(cacheOf({ saved: 0.3, onWrites: 0.022 }))).toContain(
		"saved $0.28 net",
	);
	expect(textOf(cacheOf({ saved: 0, onWrites: 0.0014 }))).toContain(
		"$0.0014 more than with no cache",
	);
	expect(textOf(cacheOf({}))).not.toMatch(/saved|more than/);
});

test("a very small share reads as the page writes it", () => {
	expect(textOf(cacheOf({ share: 0.001 }))).toContain("<1% of input read");
	expect(textOf(cacheOf({ share: 0.999 }))).toContain(">99% of input read");
});
