import { expect, test } from "bun:test";
import type { CallRow, RangeAnswer } from "@graph-bench/contracts";
import type { JsonReading } from "../lib/read-json";
import { at, rangeAnswer, rangeRun } from "./range.fixture";
import { holderOf, withEarlier, withTick } from "./range-answer";
import { openRange } from "./range-reader";

const [r1, r2, r3] = [rangeRun(1), rangeRun(2), rangeRun(3)];
const names = (answer?: { runs: { name: string }[] }) =>
	answer?.runs.map(({ name }) => name).join();

test("only the runs that moved are replaced; the others keep their own objects", () => {
	const held = rangeAnswer([r1, r2]);
	const moved = { ...r2, calls: 2, stamp: "2b" };
	const next = withTick(held, {
		...rangeAnswer([moved, r3]),
		totals: { ...held.totals, runs: 3 },
		since: held.stamp,
	});
	expect(names(next)).toBe("r1,r2,r3");
	expect(next.rows[r1.address]).toBe(held.rows[r1.address] as CallRow[]);
	expect(next.rows[r2.address]).toHaveLength(2);
	expect(next.totals.runs).toBe(3);
	expect(next.since).toBeUndefined();
});

test("a run that is gone goes with its rows; a tick nothing moved in keeps the list itself", () => {
	const held = rangeAnswer([r1, r2]);
	const none = { ...rangeAnswer([]), since: held.stamp };
	expect(withTick(held, none).runs).toBe(held.runs);
	const next = withTick(held, { ...none, gone: [r1.address] });
	expect(names(next)).toBe("r2");
	expect(next.rows).not.toHaveProperty([r1.address]);
});

test("a whole answer replaces what is held", () => {
	expect(names(withTick(rangeAnswer([r1, r2]), rangeAnswer([r3])))).toBe("r3");
});

test("the part before comes in front, once, and says what is before it", () => {
	const held = {
		...rangeAnswer([r2, r3]),
		earlier: { runs: 1, before: "r2" },
	};
	const all = withEarlier(held, rangeAnswer([r1, r2]));
	expect(names(all)).toBe("r1,r2,r3");
	expect(all.earlier).toBeUndefined();
	// a run of a part not read yet moved: it is read with its part
	const tick = { ...rangeAnswer([r1]), since: held.stamp };
	expect(names(withTick(held, tick))).toBe("r2,r3");
	expect(withTick(held, tick).earlier?.before).toBe("r2");
});

test("a nested run is found in the run that holds it", () => {
	const holding = rangeRun(4, {
		nested: [
			{ graphId: "profile", name: "r9", status: "success", startedAt: at(4) },
		],
	});
	expect(holderOf([r1, holding], "profile", "r9")).toBe(holding);
	expect(holderOf([r1, holding], "intake", "r1")).toBe(r1);
	expect(holderOf([r1, holding], "profile", "r1")).toBeUndefined();
});

/** A reader whose answers are given by hand, its pauses none. */
function reader(answers: JsonReading<RangeAnswer<CallRow>>[]) {
	const paths: string[] = [];
	const opened = openRange(
		"calls",
		{ from: "a", to: "b", graph: ["x", "y"], thread: "t" },
		async <T>(path: string) => {
			paths.push(path);
			return answers.shift() as JsonReading<T>;
		},
		async () => undefined,
	);
	return { opened, paths };
}
const settled = () => new Promise((done) => setTimeout(done, 5));

test("read whole once, then what moved; a failed read keeps what was read and is made again once the bench is heard, never on its own", async () => {
	const { opened, paths } = reader([
		{ value: rangeAnswer([r1]) },
		{ problem: "500" },
		{ value: { ...rangeAnswer([r2]), since: "1" } },
	]);
	const seen: string[] = [];
	const stop = opened.subscribe(() => {
		const { answer, problem } = opened.reading();
		seen.push(`${names(answer)} ${problem ?? ""}`.trim());
	});
	opened.tick();
	await settled();
	expect(paths).toEqual([
		"/api/range/calls?from=a&to=b&graph=x&graph=y&thread=t",
	]);
	opened.heard();
	await settled();
	expect(paths).toHaveLength(1);
	opened.tick();
	await settled();
	expect(paths).toHaveLength(2);
	opened.heard();
	await settled();
	expect(paths[2]).toEndWith("&changed=1");
	expect(seen).toEqual(["r1", "r1 500", "r1,r2"]);
	stop();
	opened.tick();
	opened.heard();
	await settled();
	expect(paths).toHaveLength(3);
});

test("a range that moves while the bench is away asks nothing of it; heard again, it is read where it moved to", async () => {
	const { opened, paths } = reader([
		{ value: rangeAnswer([r1]) },
		{ problem: "unreachable" },
		{ value: rangeAnswer([r2]) },
	]);
	opened.subscribe(() => undefined);
	opened.tick();
	await settled();
	opened.tick();
	await settled();
	expect(opened.reading().problem).toBe("unreachable");
	opened.moveTo({ from: "c", to: "d" });
	opened.moveTo({ from: "e", to: "f" });
	await settled();
	expect(paths).toHaveLength(2);
	opened.heard();
	await settled();
	expect(paths).toHaveLength(3);
	expect(paths[2]).toContain("from=e&to=f");
	expect(names(opened.reading().answer)).toBe("r2");
});

test("the part before is asked by its own mark", async () => {
	const { opened, paths } = reader([
		{ value: { ...rangeAnswer([r2]), earlier: { runs: 1, before: "c1" } } },
		{ value: rangeAnswer([r1]) },
	]);
	opened.subscribe(() => undefined);
	opened.tick();
	await settled();
	opened.earlier();
	expect(opened.reading().readsEarlier).toBe(true);
	await settled();
	expect(paths[1]).toEndWith("&before=c1");
	expect(names(opened.reading().answer)).toBe("r1,r2");
	expect(opened.reading().readsEarlier).toBeUndefined();
});

test("a range that moves is read whole, what was read staying until then; a run come in with it is new, one it left out is gone", async () => {
	const { opened, paths } = reader([
		{ value: rangeAnswer([r1, r2]) },
		{ value: rangeAnswer([r2, r3]) },
	]);
	const seen: string[] = [];
	const stop = opened.subscribe(() =>
		seen.push(names(opened.reading().answer) ?? "none"),
	);
	opened.tick();
	await settled();
	opened.moveTo({ from: "a2", to: "b2", graph: ["x", "y"], thread: "t" });
	expect(names(opened.reading().answer)).toBe("r1,r2");
	await settled();
	expect(paths[1]).toBe(
		"/api/range/calls?from=a2&to=b2&graph=x&graph=y&thread=t",
	);
	expect(seen).toEqual(["r1,r2", "r2,r3"]);
	expect([...(opened.reading().arrived ?? [])]).toEqual([r3.address]);
	opened.moveTo({ from: "a2", to: "b2", graph: ["x", "y"], thread: "t" });
	await settled();
	expect(paths).toHaveLength(2);
	stop();
});
