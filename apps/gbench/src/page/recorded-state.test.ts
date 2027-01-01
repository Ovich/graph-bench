// What the poll says of the records.
import { expect, test } from "bun:test";
import { folderWith } from "../calls/capture-fixture-files";
import { setupOf } from "../records/recorded-fixture";
import { recordedStateOf } from "./recorded-state";

test("the poll counts the experiments for the rail, and says nothing while there is none (GP1 GUI-14)", () => {
	const { records } = folderWith();
	const poll = () => recordedStateOf(records).experiments;
	expect(poll()).toBeUndefined();
	records.experiments.add("one", setupOf());
	expect(poll()).toEqual({ count: 1 });
	records.experiments.add("two", setupOf());
	expect(poll()).toEqual({ count: 2 });
});
