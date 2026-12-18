// A draft as compare/ shows it: `show baseline` says it is the cases' current requests; one case count for the CLI and the page.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VerbRequest } from "@graph-bench/contracts";
import { Experiment, experimentVerb } from "../experiment";
import { Records } from "../records";
import { RECORDED } from "../records/recorded-fixture";
import { shownBaseline } from "./compare-show";
import { overviewLines } from "./overview-lines";

const QUESTION = "Shorter, every fact kept?";
const RUBRIC = JSON.stringify({
	judged: [{ name: "facts", asks: "Is every fact there?" }],
	checks: [{ name: "length", passes_when: "under 120 words" }],
});

function project() {
	const home = mkdtempSync(join(tmpdir(), "gbench-draft-show-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-16T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const context = { folder, clock, authHeader: undefined, records };
	records.labs.create({ name: "w", source: RECORDED, folder });
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	const verb = (
		args: string[],
		flags: Record<string, string | boolean> = {},
		inputText?: string,
	) =>
		experimentVerb(context, {
			verb: "experiment",
			args,
			flags,
			folder: ".",
			...(inputText ? { inputText } : {}),
		} as VerbRequest);
	return { records, context, verb };
}

async function filled(bench: ReturnType<typeof project>) {
	await bench.verb([QUESTION], { cases: "w", why: "one case" });
	await bench.verb([], { ok: "ok" });
	await bench.verb([], { rubric: RUBRIC, why: "facts" }, RUBRIC);
	await bench.verb([], { ok: "ok" });
	await bench.verb(
		[],
		{ mandate: true },
		JSON.stringify({ budget: 0.5, involve: "at-end", why: "pilot" }),
	);
	return bench.verb([], { ok: "ok" });
}

test("show baseline on a draft: the cases' current requests, drawn after the yes, never the original", async () => {
	const bench = project();
	await bench.verb([QUESTION], { cases: "w", why: "one case" });
	const shown = shownBaseline(bench.context as never);
	expect(shown.text).toBe(
		"baseline: the cases' current requests (w), drawn after the yes (exp:1, draft)",
	);
	expect(shown.next).toEqual(["gbench show '@draft'"]);
});

test("one case count, CLI and page: versions tried on so many of all the cases", async () => {
	const bench = project();
	await filled(bench);
	await bench.verb([], { ok: "go" });
	const experiment = bench.records.experiments.get(1) as never;
	const counts = Experiment.caseCounts(bench.context, experiment);
	expect(Experiment.detail(bench.context, "exp:1")?.cases).toEqual(counts);
	expect(
		overviewLines(
			{
				versions: [],
				comparisons: [],
				decisions: [],
				reference: { version: "original", by: "start" },
			} as never,
			{ failed: 0, isEnded: false, cases: { tried: 54, of: 164 } },
		).counts[0],
	).toContain("0 versions on up to 54 cases each");
});
