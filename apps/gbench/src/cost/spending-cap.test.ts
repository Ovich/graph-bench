// The project's spending cap (node-replay#D17): set in the person's words, standing until raised, counting from the
// first cap; a $0 send always goes, a paid one needs a cap and room under it.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Records } from "../records";
import { budgetVerb } from "./budget-verb";
import { CAP_LINE, capGate, spendingOf } from "./spending-cap";

function bench() {
	const home = mkdtempSync(join(tmpdir(), "gbench-cap-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	const context = {
		folder,
		clock: () => new Date(),
		authHeader: undefined,
		records,
	};
	const budget = (args: string[], ok?: string) =>
		budgetVerb(context, {
			verb: "budget",
			args,
			flags: ok ? { ok } : {},
			folder,
		});
	return { records, budget };
}

test("no cap: a paid send refused with the line that sets one; a $0 send goes; budget alone says none is set", async () => {
	const { records, budget } = bench();
	const refused = capGate(records, 0.02, "a scratch replay");
	expect(refused?.exit).toBe(EXIT.refused);
	expect(refused?.refused).toStartWith(
		"no spending cap set: a scratch replay (est. $0.020)",
	);
	expect(refused?.next).toEqual([CAP_LINE]);
	expect(capGate(records, 0, "a $0 sample")).toBeUndefined();
	expect(capGate(records, null, "an unpriced send")?.refused).toContain(
		"no price known",
	);
	expect((await budget([])).text).toStartWith("no spending cap set");
});

test("a cap is dollars in the person's words; $0 refuses every priced send, a $0 one goes; over what is left refused", async () => {
	const { records, budget } = bench();
	expect((await budget(["5"])).exit).toBe(EXIT.refused);
	expect((await budget(["lots"], "yes")).exit).toBe(EXIT.refused);
	const zero = await budget(["$0"], "nothing paid yet");
	expect(zero.exit).toBe(EXIT.done);
	expect(zero.text).toContain("cap $0.00 · spent $0.00 · left $0.00");
	expect(capGate(records, 0.01, "a round")?.refused).toContain(
		"over the project's cap",
	);
	expect(capGate(records, 0, "a $0 round")).toBeUndefined();
	expect(capGate(records, null, "an unpriced send")).toBeDefined();
	await budget(["0.05"], "five cents");
	expect(capGate(records, 0.05, "a round")).toBeUndefined();
	const over = capGate(records, 0.06, "a round");
	expect(over?.refused).toContain("passes the $0.050 cap; nothing sent");
	expect(over?.next).toEqual(["gbench budget 0.06 --ok '<their words>'"]);
});

test("spent counts from the first cap, kept when it is raised, split by where it went", async () => {
	const { records, budget } = bench();
	await budget(["1"], "a dollar");
	const first = spendingOf(records);
	await Bun.sleep(5);
	await budget(["2"], "two now");
	const raised = spendingOf(records);
	expect(raised?.cap).toMatchObject({
		dollars: 2,
		ok: "two now",
		since: first?.cap.since,
	});
	expect(raised?.spent).toEqual({
		total: 0,
		experiments: 0,
		scratch: 0,
		labs: 0,
		recordings: 0,
	});
	expect(raised?.left).toBe(2);
});
