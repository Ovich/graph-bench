import { expect, test } from "bun:test";
import { firstApart } from "./words-alike";

test("a bench's port, its process, the time and its files' size are not compared; any other word is", () => {
	expect(
		firstApart(
			"page http://localhost:47208 pid 12\nr1  2 min ago, 71.2 MB (records 51.1 MB; other 20.0 MB)\nat midnight, in 18 h 56 min · 76.9 MB on disk",
			"page http://localhost:47301 pid 977\nr1  3 min ago, 71.3 MB (records 51.2 MB; other 20.0 MB)\nat midnight, in 54 min · 77.2 MB on disk",
		),
	).toBeUndefined();
	expect(firstApart("one\nr1 judged", "one\nr1 stopped\nmore")).toEqual({
		line: 2,
		was: "r1 judged",
		is: "r1 stopped",
	});
	expect(firstApart("one", "one\ntwo")).toEqual({
		line: 2,
		was: "(nothing)",
		is: "two",
	});
});
