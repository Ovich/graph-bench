// A path read again and again: one read at a time, what came meanwhile read once after it, the last good value kept.
import { afterEach, expect, test } from "bun:test";
import { type JsonReading, repeatedRead } from "./read-json";

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

/** Each fetch waits for its turn to be answered or refused, as an abort refuses it. */
function heldFetches() {
	const held: { answer: (value: unknown) => void; fail: () => void }[] = [];
	globalThis.fetch = ((_path: string, init?: RequestInit) =>
		new Promise<Response>((resolve, reject) => {
			init?.signal?.addEventListener("abort", () =>
				reject(new DOMException("aborted", "AbortError")),
			);
			held.push({
				answer: (value) => resolve(Response.json(value)),
				fail: () => reject(new TypeError("Failed to fetch")),
			});
		})) as typeof fetch;
	return held;
}
const settled = () => Bun.sleep(1);

test("one read in flight; what is asked meanwhile is one more read, after it", async () => {
	const held = heldFetches();
	const got: JsonReading<number>[] = [];
	const read = repeatedRead<number>("/p", (reading) => got.push(reading));
	for (let seq = 0; seq < 5; seq++) read.again();
	expect(held).toHaveLength(1);
	held[0]?.answer(1);
	await settled();
	expect(held).toHaveLength(2);
	held[1]?.answer(2);
	await settled();
	expect(held).toHaveLength(2);
	expect(got).toEqual([{ value: 1 }, { value: 2 }]);
});

test("a failed read keeps the last good value, its failure beside it; with none yet it is the failure", async () => {
	const held = heldFetches();
	const got: JsonReading<number>[] = [];
	const read = repeatedRead<number>("/p", (reading) => got.push(reading));
	// T26: the bench away is said in words, never the browser's error
	const failed = "no answer from the bench";
	for (const turn of ["fail", "answer", "fail", "fail", "answer"] as const) {
		read.again();
		held.at(-1)?.[turn](7);
		await settled();
	}
	expect(got).toEqual([
		{ problem: failed },
		{ value: 7 },
		{ value: 7, failed },
		{ value: 7, failed },
		{ value: 7 },
	]);
});

test("stopped, the read in flight is aborted, says nothing, and none follows", async () => {
	const held = heldFetches();
	const got: JsonReading<number>[] = [];
	const read = repeatedRead<number>("/p", (reading) => got.push(reading));
	read.again();
	read.again();
	read.stop();
	await settled();
	expect(held).toHaveLength(1);
	expect(got).toEqual([]);
});
