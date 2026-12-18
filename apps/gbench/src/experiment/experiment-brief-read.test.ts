// A try's read paths in `show v:<variant> --brief` go through the one reply reader (lib/reply-paths): a path a try
// cannot hold, or one that finds nothing, says why on the brief itself (fix-brief-read-note).
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Records } from "../records";
import { RECORDED } from "../records/recorded-fixture";
import { Experiment, experimentVerb } from ".";
import { briefOf } from "./experiment-reads";

const clock = () => new Date("2026-12-11T10:00:00Z");

test("the brief says why a read path is empty: a field a try cannot hold, and a content block that is not text", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-brief-read-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({
		name: "w",
		source: RECORDED,
		folder: join(folder, "w"),
	});
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	const mandate = JSON.stringify({
		good: "g",
		read: ["outcome", "response.content[0].text"],
		budget: 1,
		cases: "w",
		self_check: false,
		involve: "together",
		peers: [],
	});
	const opened = await experimentVerb(context, {
		verb: "experiment",
		args: ["q"],
		flags: { agreed: "yes" },
		folder: ".",
		inputText: mandate,
	});
	expect(opened.exit).toBe(EXIT.done);
	const gated = Experiment.gate(context, {
		lab: "w",
		variant: "w",
		kind: "counted",
	});
	expect(gated.go).toBe(true);
	records.tries.add({
		variant: "w",
		round: 1,
		n: 1,
		kind: "try",
		status: "answered",
		cost: 0.001,
		sentMs: 1,
		response: {
			content: [
				{ type: "thinking", thinking: "…" },
				{ type: "text", text: "hi" },
			],
		},
		...(gated.go && gated.experiment !== undefined
			? { experiment: gated.experiment }
			: {}),
	});
	const brief = briefOf(context, "v:w", undefined).text;
	expect(brief).toContain(
		"outcome: null (outcome: not in a try (a try holds response.* and usage.* only))",
	);
	expect(brief).toContain("response.content[0].text: null (");
	expect(brief).toContain("content[0] is thinking");
});
