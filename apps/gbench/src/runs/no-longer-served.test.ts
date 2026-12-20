import { expect, test } from "bun:test";
import { noLongerServedOf } from "./next-lines";

test("a graph its server no longer lists is said so, with next lines that work", () => {
	const { why, next } = noLongerServedOf(
		"research_py",
		"http://127.0.0.1:2031",
	);
	expect(why).toBe(
		"http://127.0.0.1:2031 answers but no longer serves research_py; gbench doctor lists what it serves",
	);
	expect(why).not.toContain("can't reach");
	expect(next[0]).toBe("gbench doctor --url http://127.0.0.1:2031");
	expect(next[1]).toEndWith("gbench attach research_py <url>");
	expect(next.join("\n")).not.toContain("attach research_py http");
});
