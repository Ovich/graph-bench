import { expect, test } from "bun:test";
import {
	historyKeyOf,
	historyPlaceOf,
	historyPlaceOfKey,
} from "./history-place";

const keyOf = (...args: Parameters<typeof historyPlaceOf>) =>
	historyKeyOf(historyPlaceOf(...args));

test("an experiment's address holds no tool, a run's holds the one shown", () => {
	expect(keyOf({ lab: "", experiment: "exp:1" }, "calls")).toBe("exp:1");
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

test("an experiment's and a comparison's address are the words a human says, and are read back", () => {
	const comparison = { lab: "", comparison: { n: 4, pair: 12 } };
	expect(keyOf({ ...comparison, experiment: "exp:1" }, "calls")).toBe(
		"compare:4/12",
	);
	expect(historyPlaceOfKey("compare:4/12")).toEqual({ address: comparison });
	const version = {
		lab: "",
		experiment: "exp:1",
		round: { variant: "case-05-2", round: 1 },
	};
	expect(keyOf(version, "calls")).toBe("exp:1/v:case-05-2/r:1");
	expect(historyPlaceOfKey("exp:1/v:case-05-2/r:1")).toEqual({
		address: version,
	});
	// one of its replies
	const reply = { ...version, round: { ...version.round, try: 11 } };
	expect(keyOf(reply, "calls")).toBe("exp:1/v:case-05-2/r:1/t:11");
	expect(historyPlaceOfKey("exp:1/v:case-05-2/r:1/t:11")).toEqual({
		address: reply,
	});
	// the pair that read a reply
	const reads = { lab: "", comparison: { n: 4, reads: "v:case-05-2/t:11" } };
	expect(keyOf(reads, "calls")).toBe("compare:4/v:case-05-2/t:11");
	expect(historyPlaceOfKey("compare:4/v:case-05-2/t:11")).toEqual({
		address: reads,
	});
	expect(historyPlaceOfKey("exp:19")).toEqual({
		address: { lab: "", experiment: "exp:19" },
	});
	// as an older page wrote it
	expect(
		historyPlaceOfKey('{"address":{"lab":"","experiment":"exp:1"}}'),
	).toEqual({ address: { lab: "", experiment: "exp:1" } });
});

test("a criterion's calibration disagreements are an address of their own, read back", () => {
	const place = {
		address: {
			lab: "",
			experiment: "exp:24",
			calibration: true as const,
			disagreements: "no BS",
		},
	};
	const key = historyKeyOf(place);
	expect(key).toBe("exp:24/calibration/disagreements/no%20BS");
	expect(historyPlaceOfKey(key)).toEqual(place);
	expect(historyPlaceOfKey("exp:24/calibration")).toEqual({
		address: { lab: "", experiment: "exp:24", calibration: true },
	});
});
