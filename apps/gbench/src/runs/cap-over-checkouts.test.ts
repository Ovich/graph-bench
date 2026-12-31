// The day's budget is the project's: what a run started from one checkout holds stops a paid send from another, and the
// page's Run with it (page-apart#D12).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setDailyBudget } from "../cost/daily-budget";
import { capGate, holdRunEstimate, keepHeldNow } from "../cost/spending-cap";
import { shopWith } from "../experiment/shop.fixture";
import { Lab, labVerb } from "../lab";
import { LabReading } from "../lab/reading";
import { Records } from "../records";
import { RunReading } from "./reading";

test("a run under way in one checkout holds its dollars on the other's sends and on the page's Run, until it ends", async () => {
	const { records, folder, context } = shopWith({ dollars: 0 });
	writeFileSync(join(folder, "langgraph.json"), '{"graphs":{},"env":".env"}');
	writeFileSync(join(folder, ".env"), "ANTHROPIC_API_KEY=sk-fake-0123456789\n");
	const opened = await labVerb(context, {
		verb: "lab",
		args: [],
		flags: { "from-request": "r.json", as: "tone" },
		folder,
		inputText: JSON.stringify({
			model: "claude-haiku-5-5",
			max_tokens: 64,
			messages: [{ role: "user", content: "How many?" }],
		}),
	});
	expect(opened.exit).toBe(0);
	setDailyBudget(records, 5, "yes", new Date().toISOString());
	const checkout = Records.at(records, `${folder}-other`);
	const stopSaid = () =>
		LabReading.page({ records }, "tone", RunReading.withReplay)?.columns[0]
			?.stop;
	expect(capGate(records, 0.5, "a run")).toBeUndefined();
	expect(stopSaid()).toBeUndefined();

	// r1 is under way, started from the other checkout
	const run = { graphId: "shop", name: "r1" };
	records.runs.update(run, { status: "running", endedAt: undefined });
	holdRunEstimate(checkout, 5).toRun(run);
	const refused = capGate(records, 0.5, "a run");
	expect(refused?.refused).toContain("held by runs under way");
	expect(refused).toEqual(capGate(checkout, 0.5, "a run"));
	expect(stopSaid()).toContain("3 runs could pass today's budget");
	expect(await Lab.run(context, "tone", { of: "recorded", n: 3 })).toEqual({
		stop: stopSaid() as string,
	});

	records.runs.update(run, {
		status: "success",
		endedAt: "2026-12-19T10:00:00Z",
	});
	expect(capGate(records, 0.5, "a run")).toBeUndefined();
	// the watch's tick, which tells the page
	keepHeldNow(records);
	expect(stopSaid()).toBeUndefined();
});
