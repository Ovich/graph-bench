// A lab's changed send under the project's cap (node-replay#D17, FIX4): a model with no price refused, named, as every
// other send's is, until the person takes it as $0 for that send; free sends never asked.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setCap } from "../cost/spending-cap";
import { Records } from "../records";
import { paidSendRefusal } from "./free-sends";
import type { LabContext } from "./lab-context";

function labContext(more: Partial<LabContext> = {}): LabContext {
	const home = mkdtempSync(join(tmpdir(), "gbench-lab-cap-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	setCap(records, 1, "a dollar", new Date().toISOString());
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
	expect(
		paidSendRefusal(context, "free", null, "a free sample", ["house-model-7"]),
	).toBeUndefined();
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
