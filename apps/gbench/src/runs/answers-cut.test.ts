// `show v:<variant> --answers --json` is read by graders: no default cut, and under an explicit `--max` whole tries go
// from each side's end, named in `cut`, never an empty side (fix-brief-counts).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { showVerb } from "./index";

async function shownAnswers(flags: Record<string, string | boolean>) {
	const home = mkdtempSync(join(tmpdir(), "gbench-answers-cut-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-11T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	records.labs.create({
		name: "w",
		source: { from: "new" },
		folder: join(folder, "w"),
	});
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	for (let n = 1; n <= 15; n++)
		records.tries.add({
			variant: "w",
			round: 1,
			n,
			kind: "try",
			status: "answered",
			cost: 0,
			sentMs: n,
			response: {
				content: [{ type: "text", text: `${n} ${"x".repeat(1500)}` }],
			},
		});
	const answer = await showVerb(
		{ folder, clock, authHeader: undefined, records },
		{ verb: "show", args: ["v:w"], flags: { answers: true, ...flags }, folder },
	);
	records.close();
	return answer.data as { sides: { tries: { n: number }[] }[]; cut?: string[] };
}

test("--answers data is whole without --max, even over the default cap", async () => {
	const data = await shownAnswers({});
	expect(data.sides[0]?.tries.length).toBe(15);
	expect(data.cut).toBeUndefined();
});

test("--answers data under an explicit --max drops whole tries from the end and names them", async () => {
	const data = await shownAnswers({ max: "1000" });
	const kept = data.sides[0]?.tries.length ?? 0;
	expect(kept).toBeGreaterThan(0);
	expect(kept).toBeLessThan(15);
	expect(data.cut?.[0]).toBe(`v:w t:${kept + 1}-15 cut: a higher --max`);
});
