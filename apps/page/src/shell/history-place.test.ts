import { expect, test } from "bun:test";
import { NOW_PLACE } from "../attention";
import { calibrationPlaceOf } from "../experiment";
import {
	historyKeyOf,
	historyPlaceOf,
	historyPlaceOfKey,
} from "./history-place";
import { addressFrom } from "./page-address";

const keyOf = (...args: Parameters<typeof historyPlaceOf>) =>
	historyKeyOf(historyPlaceOf(...args));

test("the Experiments screen's address holds no tool, a run's holds the one shown", () => {
	expect(keyOf({ lab: "" }, "calls")).toBe("experiments");
	expect(historyPlaceOfKey("experiments")).toEqual({ address: { lab: "" } });
	expect(keyOf({ graphId: "g", run: "r1" }, "calls")).toBe("g/r1?tool=calls");
});

test("L-5: a graph's place is written as the address bar says it, run, call and tool; read back whole", () => {
	const places = [
		{ address: { graphId: "g" }, tool: "graph" },
		{ address: { graphId: "g", run: "r12" }, tool: "store" },
		{ address: { graphId: "g", run: "r12", call: "0002" }, tool: "calls" },
		{ address: { graphId: "my graph", run: "r/1#x" }, tool: "cost" },
		{
			address: {
				graphId: "g",
				run: "r3",
				fromClient: { channel: "notes&x", step: 4, row: 9 },
			},
			tool: "state",
		},
		{ tool: "cache" },
	] as const;
	for (const place of places)
		expect(historyPlaceOfKey(historyKeyOf(place))).toEqual(place);
	expect(historyKeyOf(places[2])).toBe("g/r12/0002?tool=calls");
	// a typed address without a tool is a link, read by the address field's rules, not a place the page wrote
	expect(historyPlaceOfKey("g/r12")).toBeUndefined();
	expect(historyPlaceOfKey("g/r12?tool=nowhere")).toBeUndefined();
	expect(historyPlaceOfKey("g/r12/0002/x?tool=calls")).toBeUndefined();
});

test("a hash an earlier page wrote as JSON still opens its place", () => {
	expect(
		historyPlaceOfKey('{"address":{"graphId":"g","run":"r1"},"tool":"calls"}'),
	).toEqual({ address: { graphId: "g", run: "r1" }, tool: "calls" });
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

test("a calibration's address opens the Calibration screen, and is written back as it was", () => {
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

test("doc 1374: Now's address is the word now, with no tool, read back as Now", () => {
	expect(historyKeyOf(historyPlaceOf(NOW_PLACE, "calls"))).toBe("now");
	expect(historyPlaceOfKey("now")).toEqual({ address: NOW_PLACE });
	expect(addressFrom("now", "demo", ["intake"])).toEqual({ goTo: NOW_PLACE });
	expect(addressFrom("demo/now", "demo", ["intake"])).toEqual({
		goTo: NOW_PLACE,
	});
});
