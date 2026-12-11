// fix-asks-in-groups: every asked try shows its ask, under a collapsed identical group too, on `show v:X/t:n`, and
// in --brief even when the brief cuts to its first tries.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Experiment } from "../experiment";
import { Records } from "../records";
import { labShownFor } from "./lab-show";

/** A lab `w` with `count` identical tries and an ask on try `askedN`. */
function labWithAsk(count: number, askedN: number) {
	const home = mkdtempSync(join(tmpdir(), "gbench-asks-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-11T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "w",
		source: { from: "new" },
		folder: join(folder, "w"),
	});
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	for (let n = 1; n <= count; n++)
		records.tries.add({
			variant: "w",
			round: 1,
			n,
			kind: "try",
			status: "answered",
			cost: 0,
			sentMs: n,
			response: { content: [{ type: "text", text: "same answer" }] },
		});
	records.tries.add({
		variant: "w",
		round: 2,
		n: askedN,
		kind: "ask",
		question: "why?",
		status: "answered",
		cost: 0,
		sentMs: 100,
		response: { content: [{ type: "text", text: "the cause\nmore" }] },
	});
	return context;
}

test("--answers names a collapsed group's ask by its try", () => {
	const context = labWithAsk(15, 13);
	const shown = labShownFor(context, "v:w", { answers: true });
	expect(shown.text).toContain("15/15 identical");
	expect(shown.text).toContain("t:13 asked why: the cause");
});

test("show v:X/t:n prints the try's asks", () => {
	const context = labWithAsk(15, 13);
	expect(labShownFor(context, "v:w/t:13", {}).text).toContain(
		"t:13 asked why: the cause",
	);
	expect(labShownFor(context, "v:w/t:2", {}).text).not.toContain("asked why");
});

test("--brief keeps an asked try in its cut", () => {
	const context = labWithAsk(15, 13);
	const brief = Experiment.brief(context, "v:w", undefined, []);
	expect(brief.text).toContain("v:w/t:13 asked why: the cause");
});
