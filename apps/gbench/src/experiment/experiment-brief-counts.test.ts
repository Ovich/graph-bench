// The brief never hides tries without saying so: it shows the failed and differing first, says "showing k of n",
// and puts a variant's tries count beside its parent's (fix-brief-counts). A peer's refiled verdict supersedes its
// earlier one in every view, the earlier kept in the records.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Records } from "../records";
import { RECORDED } from "../records/recorded-fixture";
import { Experiment, experimentVerb } from ".";
import { briefOf } from "./experiment-reads";
import { decideJudged } from "./judged.test-support";

const clock = () => new Date("2026-12-11T10:00:00Z");

async function opened(peers: { name: string }[] = []) {
	const home = mkdtempSync(join(tmpdir(), "gbench-brief-counts-"));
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
	records.variants.add({
		name: "w-2",
		lab: "w",
		snapshot: "s",
		parent: "w",
		changes: [],
	});
	const mandate = JSON.stringify({
		good: "g",
		read: ["response.text"],
		budget: 5,
		cases: "w",
		self_check: false,
		involve: "together",
		peers: peers.map((peer) => ({ ...peer, looks_for: "r" })),
	});
	const done = await experimentVerb(context, {
		verb: "experiment",
		args: ["q"],
		flags: { agreed: "yes" },
		folder: ".",
		inputText: mandate,
	});
	expect(done.exit).toBe(EXIT.done);
	const tried = (variant: string, n: number, text: string, failed = false) => {
		const gated = Experiment.gate(context, {
			lab: "w",
			variant,
			kind: "counted",
		});
		records.tries.add({
			variant,
			round: Math.ceil(n / 5),
			n,
			kind: "try",
			status: failed ? "failed" : "answered",
			...(failed ? { error: "500 overloaded" } : {}),
			cost: 0,
			sentMs: n,
			response: failed ? undefined : { content: [{ type: "text", text }] },
			...(gated.go && gated.experiment !== undefined
				? { experiment: gated.experiment }
				: {}),
		});
	};
	return { context, records, tried };
}

test("a brief over more tries than it shows says so, the failed and differing first, and both counts", async () => {
	const { context, tried } = await opened();
	for (let n = 1; n <= 15; n++)
		tried("w", n, n === 7 ? "odd" : "same", n === 2);
	for (let n = 1; n <= 5; n++) tried("w-2", n, "same");
	const brief = briefOf(context, "v:w-2", undefined).text;
	expect(brief).toContain("samples: v:w-2 5 · parent v:w 15");
	expect(brief).toContain("showing 5 of 15 tries (failed and differing first");
	expect(brief).toContain("v:w/t:2  failed: 500 overloaded");
	expect(brief).toMatch(/v:w\/t:7 {2}response\S*: odd/);
});

test("a peer's refiled verdict on the same variant supersedes its earlier one in the brief", async () => {
	const { context, tried } = await opened([{ name: "p" }]);
	tried("w", 1, "same");
	const file = (what: string, kind: string) =>
		decideJudged(context, {
			verb: "verdict",
			args: ["v:w", kind, what],
			flags: { by: "p" },
			folder: ".",
		});
	await file("first thought", "next");
	await file("second thought", "drop");
	const brief = briefOf(context, "v:w", undefined).text;
	expect(brief).toContain("second thought");
	expect(brief).not.toContain("first thought");
	expect(context.records.verdicts.ofVariant("w").length).toBe(2);
});

test("verdicts of one variant under two experiments both stand, each named by its experiment", async () => {
	const { context, records, tried } = await opened([{ name: "p" }]);
	tried("w", 1, "same");
	await decideJudged(context, {
		verb: "verdict",
		args: ["v:w", "next", "under the first"],
		flags: { by: "p" },
		folder: ".",
	});
	const first = records.verdicts.ofVariant("w")[0];
	if (!first) throw new Error("no verdict filed");
	records.verdicts.add({
		experiment: first.experiment + 1,
		variant: "w",
		kind: "drop",
		what: "under the second",
		by: { peer: "p" },
		state: "held",
	});
	const brief = briefOf(context, "v:w", undefined).text;
	expect(brief).toContain("under the first");
	expect(brief).toContain("under the second");
	expect(brief).toMatch(/under the first.*exp:\d/);
});
