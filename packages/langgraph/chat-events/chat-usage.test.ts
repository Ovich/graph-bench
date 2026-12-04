// ChatUsage.of on copies of the real API's shapes (cost-cache#D10, #D22), one per path, kept beside this test: the
// workspace reads nothing in examples/ (AGENTS.md rule 3).
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ChatUsage } from "./chat-usage";

function shape(name: string) {
	const recorded = JSON.parse(
		readFileSync(join(import.meta.dir, "real-shapes", `${name}.json`), "utf8"),
	) as { usage_metadata: unknown; provider_usage: unknown };
	return ChatUsage.of(recorded.usage_metadata, recorded.provider_usage);
}

test("Python unstreamed: the write and its 1 h split from the ephemeral fields beside a cache_creation of 0", () => {
	const usage = shape("python-unstreamed-plan-1h-write");
	expect([usage.read, usage.written, usage.plain]).toEqual([0, 4542, 25]);
	expect(usage.split).toEqual({ fiveMin: 0, oneHour: 4542 });
	expect(usage.inferenceGeo).toBe("global");
});

test("Python streamed: the write's total, its split not reported; a read is read", () => {
	const written = shape("python-streamed-think-5m-write");
	expect([written.written, written.plain]).toEqual([4736, 25]);
	expect(written.split).toBe("not reported");
	const read = shape("python-streamed-write-5m-read");
	expect([read.read, read.written, read.plain]).toEqual([4639, 0, 16]);
});

test("JS streamed: the write from cache_creation, its split from the provider's usage", () => {
	const usage = shape("js-streamed-plan-1h-write");
	expect([usage.read, usage.written, usage.plain, usage.output]).toEqual([
		0, 4833, 25, 256,
	]);
	expect(usage.split).toEqual({ fiveMin: 0, oneHour: 4833 });
	expect(usage.outputFrom).toBe("usage");
});

test("no usage at all reads as none", () => {
	expect(ChatUsage.of(undefined, undefined).reported).toBe("none");
});
