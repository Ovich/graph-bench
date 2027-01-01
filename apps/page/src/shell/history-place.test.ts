import { expect, test } from "bun:test";
import { calibrationPlaceOf } from "../experiment";
import { TODAY } from "../runs";
import {
	type HistoryPlace,
	historyKeyOf,
	historyPlaceOf,
	historyPlaceOfKey,
	isSamePlace,
	type RunsAsked,
} from "./history-place";

const TODAY_ASKED: RunsAsked = { range: TODAY, graphs: [] };
const keyOf = (...args: Parameters<typeof historyPlaceOf>) =>
	historyKeyOf(historyPlaceOf(...args));

test("the Experiments screen's address holds no tool, a run's holds the one shown", () => {
	expect(keyOf({ lab: "" }, "calls", TODAY_ASKED)).toBe("experiments");
	expect(historyPlaceOfKey("experiments")).toEqual({ address: { lab: "" } });
	expect(keyOf({ graphId: "g", run: "r1" }, "calls", TODAY_ASKED)).toBe(
		"g/r1?tool=calls&when=today",
	);
});

test("Agent feedback has an address of its own, with no tool, read back and typed", () => {
	expect(keyOf({ feedback: true }, "calls", TODAY_ASKED)).toBe("feedback");
	expect(historyPlaceOfKey("feedback")).toEqual({
		address: { feedback: true },
	});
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
		{ address: { graphId: "g", run: "exp:12~late~v3~1" }, tool: "calls" },
	] as const;
	for (const place of places)
		expect(historyPlaceOfKey(historyKeyOf(place))).toEqual(place);
	expect(historyKeyOf(places[2])).toBe("g/r12/0002?tool=calls");
	expect(historyKeyOf(places[6])).toBe("g/exp:12~late~v3~1?tool=calls");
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
	expect(keyOf({ lab: "warm" }, "calls", TODAY_ASKED)).toBe("lab:warm");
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

test("the range, the graphs and the thread shown are in the address, readable, and read back whole", () => {
	const places: HistoryPlace[] = [
		{ address: { runs: true }, tool: "calls", asked: TODAY_ASKED },
		{
			address: { graphId: "intake", run: "r8", call: "0003" },
			tool: "calls",
			asked: {
				range: { from: "2026-12-24T14:00", to: "2026-12-24T15:30" },
				graphs: ["intake", "a,b"],
				thread: "0aa3-1",
			},
		},
		{
			address: { graphId: "intake", run: "r8", pane: "run" },
			tool: "store",
			asked: { range: { when: "last-7-days" }, graphs: [] },
		},
	];
	for (const place of places)
		expect(historyPlaceOfKey(historyKeyOf(place))).toEqual(place);
	expect(historyKeyOf(places[0] as HistoryPlace)).toBe(
		"runs?tool=calls&when=today",
	);
	expect(historyKeyOf(places[1] as HistoryPlace)).toBe(
		"intake/r8/0003?tool=calls&from=2026-12-24T14:00&to=2026-12-24T15:30&graph=intake,a%252Cb&thread=0aa3-1",
	);
	// a range no calendar has is none: the run then says its day
	expect(
		historyPlaceOfKey("intake/r8?tool=calls&from=2026-12-24&to=x"),
	).toEqual({ address: { graphId: "intake", run: "r8" }, tool: "calls" });
});

test("what is opened of the run, the list's order and the filter's text are in the address; typing in the filter is the same place", () => {
	const place: HistoryPlace = {
		address: { graphId: "intake", run: "r8" },
		tool: "state",
		asked: { ...TODAY_ASKED, filter: "offer.screen & more", order: "node" },
		opened: "turn@107",
	};
	const key = historyKeyOf(place);
	expect(historyPlaceOfKey(key)).toEqual(place);
	const other = historyKeyOf({
		...place,
		asked: { ...TODAY_ASKED, order: "node" },
	});
	expect(isSamePlace(key, other)).toBe(true);
	expect(isSamePlace(key, historyKeyOf({ ...place, opened: "turn" }))).toBe(
		false,
	);
});
