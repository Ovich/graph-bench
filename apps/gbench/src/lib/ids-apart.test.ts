import { expect, test } from "bun:test";
import { idsApart } from "./ids-apart";

test("ids are cut to eight characters, or to as many as tell them apart, all alike", () => {
	expect(idsApart(["aaaabbbb-1", "ccccdddd-2"])).toEqual([
		"aaaabbbb",
		"ccccdddd",
	]);
	expect(idsApart(["aaaabbbb-01", "aaaabbbb-02", "cccc"])).toEqual([
		"aaaabbbb-01",
		"aaaabbbb-02",
		"cccc",
	]);
	expect(idsApart(["aaaabbbb-01", "aaaabbbb-01"])).toEqual([
		"aaaabbbb",
		"aaaabbbb",
	]);
	expect(idsApart([])).toEqual([]);
});
