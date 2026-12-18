import { expect, test } from "bun:test";
import { calibrationPlaceOf } from "../experiment";
import {
	historyKeyOf,
	historyPlaceOf,
	historyPlaceOfKey,
} from "./history-place";

const keyOf = (...args: Parameters<typeof historyPlaceOf>) =>
	historyKeyOf(historyPlaceOf(...args));

test("the Experiments screen's address holds no tool, a run's holds the one shown", () => {
	expect(keyOf({ lab: "" }, "calls")).toBe("experiments");
	expect(historyPlaceOfKey("experiments")).toEqual({ address: { lab: "" } });
	expect(keyOf({ graphId: "g", run: "r1" }, "calls")).toBe(
		'{"address":{"graphId":"g","run":"r1"},"tool":"calls"}',
	);
});

test("an address typed is read as at load: a run over an experiment and the other way", () => {
	expect(
		historyPlaceOfKey('{"address":{"graphId":"g","run":"r2"},"tool":"state"}'),
	).toEqual({ address: { graphId: "g", run: "r2" }, tool: "state" });
	expect(historyPlaceOfKey('{"address":{"lab":"warm"}}')).toEqual({
		address: { lab: "warm" },
	});
	// a tool an old page wrote beside a lab's address is not read back
	expect(historyPlaceOfKey('{"address":{"lab":"warm"},"tool":"cost"}')).toEqual(
		{ address: { lab: "warm" } },
	);
	expect(keyOf({ lab: "warm" }, "calls")).toBe("lab:warm");
	expect(historyPlaceOfKey("lab:warm")).toEqual({ address: { lab: "warm" } });
	expect(historyPlaceOfKey('{"tool":"cache"}')).toEqual({ tool: "cache" });
});

test("a key the page never wrote is not a place", () => {
	expect(historyPlaceOfKey("not json")).toBeUndefined();
	expect(historyPlaceOfKey('{"tool":"nowhere"}')).toBeUndefined();
	expect(historyPlaceOfKey('{"address":{"graphId":"g"}}')).toBeUndefined();
});

test("the address gbench calibrate prints opens the Calibration screen, and is written back as it was", () => {
	const key = "exp:3/calibration/disagreements/no%20BS";
	const place = historyPlaceOfKey(key);
	expect(place).toEqual({ address: { lab: key } });
	expect(historyKeyOf(place ?? {})).toBe(key);
	expect(calibrationPlaceOf(key)).toEqual({
		experiment: 3,
		disagreements: "no BS",
	});
	expect(calibrationPlaceOf("exp:3/calibration")).toEqual({ experiment: 3 });
});
