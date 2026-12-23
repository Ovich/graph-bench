// L-c: a run with no Store tab says why (store-capture: the tab is a run's with store calls only).
import { expect, test } from "bun:test";
import { RUN_STORE } from "./store.fixture";
import { storeAbsenceOf } from "./use-run-store";

const none = { ...RUN_STORE, ops: [], changes: [], misses: [] };

test("L-c: a run that made no store call says so, and that its Store tab is shown for one that did", () => {
	expect(storeAbsenceOf({ value: none })).toBe(
		"no store call in this run: Store shows for a run with store calls",
	);
});

test("L-c: a run no hook could capture says why, in the instance's words", () => {
	expect(
		storeAbsenceOf({
			value: { ...none, uncaptured: "Python graphs keep none" },
		}),
	).toBe("none kept: Python graphs keep none");
});

test("a run with store calls, a store not read yet or not readable: nothing said", () => {
	expect(storeAbsenceOf({ value: RUN_STORE })).toBeUndefined();
	expect(storeAbsenceOf(undefined)).toBeUndefined();
	expect(storeAbsenceOf({ problem: "500 boom" })).toBeUndefined();
});
