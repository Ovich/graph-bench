// A lab's changed send under the project's cap (node-replay#D17, FIX4): a model with no price refused, named, as every
// other send's is, until the person takes it as $0 for that send; free sends never asked while no cap is set.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setCap } from "../cost/spending-cap";
import { Records } from "../records";
import { paidSendRefusal } from "./free-sends";
import type { LabContext } from "./lab-context";

function labContext(more: Partial<LabContext> = {}, dollars = 1): LabContext {
	const home = mkdtempSync(join(tmpdir(), "gbench-lab-cap-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	if (dollars) setCap(records, dollars, "go on", new Date().toISOString());
	return {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
		...more,
	};
}

test("a changed send of an unpriced model is refused naming it, next: its price or --unpriced-ok", () => {
	const context = labContext({ command: "gbench resend house-lab --n 2" });
	const stopped = paidSendRefusal(
		context,
		"counted",
		null,
		"a changed send of v:house-lab-2",
		["house-model-7"],
	);
	expect(stopped?.why).toBe(
		"a changed send of v:house-lab-2 calls house-model-7, with no price: it would pass the cap as $0; nothing sent",
	);
	expect(stopped?.next[0]).toContain('add "house-model-7"');
	expect(stopped?.next[1]).toBe(
		"gbench resend house-lab --n 2 --unpriced-ok '<their words>'",
	);
	// once a budget is set, a lab's first samples and its asks are held to it as well
	for (const kind of ["free", "ask"] as const)
		expect(
			paidSendRefusal(context, kind, null, "a send", ["house-model-7"])?.exit,
		).toBe(2);
});

test("--unpriced-ok lets that send go; a priced model goes within the cap as before", () => {
	const context = labContext({ unpricedOk: "a local model, free" });
	expect(
		paidSendRefusal(context, "counted", null, "a changed send", [
			"house-model-7",
		]),
	).toBeUndefined();
	expect(
		paidSendRefusal(labContext(), "counted", 0.02, "a changed send", []),
	).toBeUndefined();
});

test("with no budget set a lab's first samples and its asks go; a budget spent holds them too", () => {
	const none = labContext({}, 0);
	const spent = labContext({}, 0.01);
	for (const kind of ["free", "ask"] as const) {
		expect(paidSendRefusal(none, kind, 0.02, "a send")).toBeUndefined();
		expect(paidSendRefusal(spent, kind, 0.02, "a send")?.why).toContain(
			"over the project's cap: a send (est. $0.020)",
		);
	}
});
