// A tag sends what each lab sent last: with a lab's files edited since, it would measure nothing, so it is refused before
// anything is sent or paid.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setDailyBudget } from "../cost/daily-budget";
import { tagBench } from "./tag-unit-bench";

test("a tag whose labs have edited files is refused, each named, nothing sent; sent by name, the tag then repeats the edit", async () => {
	const bench = tagBench();
	try {
		for (const name of ["a1x", "a2x", "a3x"]) await bench.lab(name);
		const { records } = bench.context;
		setDailyBudget(records, 50, "go on", new Date().toISOString());
		const edit = (name: string) => {
			const folder = records.labs.get(name)?.folder ?? "";
			const file = readdirSync(folder, { withFileTypes: true }).find(
				(each) =>
					each.isFile() &&
					readFileSync(join(folder, each.name), "utf8").startsWith(name),
			)?.name;
			const path = join(folder, file ?? "");
			writeFileSync(path, `${readFileSync(path, "utf8")} in other words`);
		};
		expect((await bench.resend({ tag: "t", n: "1" })).exit).toBe(0);
		const sent = bench.total();

		edit("a1x");
		edit("a3x");
		for (const dry of [false, true]) {
			const refusal = await bench.resend({ tag: "t", n: "1", dry });
			expect(refusal.exit).toBe(2);
			expect(refusal.text).toContain(
				"2 of 3 labs have edited files that --tag does not send: a1x, a3x",
			);
			expect(refusal.next.join()).toContain("resend a1x");
		}
		expect(bench.total()).toBe(sent);

		// what was sent before may still be finished: said, not refused
		const finished = await bench.resend({ tag: "t", n: "1", missing: true });
		expect(finished.exit).toBe(0);
		expect(finished.text).toContain("2 of 3 labs have edited files");

		for (const name of ["a1x", "a3x"])
			expect((await bench.resend({ n: "1" }, [name])).exit).toBe(0);
		const again = await bench.resend({ tag: "t", n: "1" });
		expect(again.exit).toBe(0);
		expect(again.text).not.toContain("edited files");
		expect(bench.answeredOf("a1x")).toBe(1);
	} finally {
		bench.end();
	}
});
