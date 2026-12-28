// A path read again and again: one read at a time, what came meanwhile read once after it, the last good value kept.
import { afterEach, expect, test } from "bun:test";
import { type JsonReading, piecesOf, repeatedRead } from "./read-json";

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
	const read = repeatedRead<number>("/p", (reading) => got.push(reading), 0);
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
	const read = repeatedRead<number>("/p", (reading) => got.push(reading), 0);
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
	const read = repeatedRead<number>("/p", (reading) => got.push(reading), 0);
	read.again();
	read.again();
	read.stop();
	await settled();
	expect(held).toHaveLength(1);
	expect(got).toEqual([]);
});

test("F41: many changes a second are one read each interval, the last of them never missed; after a rest, read at once", async () => {
	const held = heldFetches();
	const got: JsonReading<number>[] = [];
	const every = 60;
	const read = repeatedRead<number>(
		"/p",
		(reading) => got.push(reading),
		every,
	);
	const from = performance.now();
	let change = 0;
	while (performance.now() - from < 5 * every) {
		change++;
		read.again();
		held.splice(0).forEach((each) => {
			each.answer(change);
		});
		await Bun.sleep(4);
	}
	const last = change;
	await Bun.sleep(2 * every);
	held.splice(0).forEach((each) => {
		each.answer(last);
	});
	await settled();
	expect(change).toBeGreaterThan(2 * got.length);
	expect(got.length).toBeLessThanOrEqual(7);
	expect(got.at(-1)).toEqual({ value: last });
	await Bun.sleep(every);
	read.again();
	expect(held).toHaveLength(1);
});

const long = {
	career: "a story long enough to be folded on its own line",
	n: [1, 2],
};
const json = JSON.stringify(long);

test("a text that is only JSON is that one piece, however short", () => {
	expect(piecesOf(' {"a":1}\n')).toEqual([{ json: { a: 1 } }]);
});

test("words with no JSON, or with a short one, stay words", () => {
	expect(piecesOf('say {"a":1} back')).toEqual([{ words: 'say {"a":1} back' }]);
	expect(piecesOf("a [note] and a { brace")).toEqual([
		{ words: "a [note] and a { brace" },
	]);
});

test("each JSON among words is cut out, in order, its strings' brackets skipped", () => {
	const other = [{ said: 'a } bracket in a string, and an escaped " too ]' }];
	expect(
		piecesOf(`# one\n${json}\n\n# two\n${JSON.stringify(other)}\nthen`),
	).toEqual([
		{ words: "# one" },
		{ json: long },
		{ words: "# two" },
		{ json: other },
		{ words: "then" },
	]);
});

test("a code fence around a JSON goes with it", () => {
	expect(piecesOf(`before\n\`\`\`json\n${json}\n\`\`\`\nafter`)).toEqual([
		{ words: "before" },
		{ json: long },
		{ words: "after" },
	]);
});

test("escaped JSON is unescaped once", () => {
	const escaped = JSON.stringify(json).slice(1, -1);
	expect(piecesOf(escaped)).toEqual([{ json: long }]);
});
