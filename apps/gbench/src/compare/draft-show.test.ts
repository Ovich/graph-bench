// A draft as compare/ shows it: `show baseline` names the part or its lack; one case count for the CLI and the page.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { VerbRequest } from "@graph-bench/contracts";
import { Experiment, experimentVerb } from "../experiment";
import { Records } from "../records";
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
	records.labs.create({ name: "w", source: { from: "new" }, folder });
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
	await bench.verb([QUESTION]);
	await bench.verb([], { baseline: "w", why: "recorded" });
	await bench.verb([], { cases: "6", held: "2", why: "six" });
	await bench.verb([], { rubric: RUBRIC, why: "facts" }, RUBRIC);
	await bench.verb([], { budget: "0.5", why: "pilot" });
	return bench.verb([], { involve: "at-end", why: "end" });
}

test("show baseline on a draft: the part named, or missing, never the original", async () => {
	const bench = project();
	await bench.verb([QUESTION]);
	const missing = shownBaseline(bench.context as never);
	expect(missing.text).toBe("baseline missing (exp:1, draft)");
	expect(missing.next[0]).toContain("gbench experiment --baseline");
	await bench.verb([], { baseline: "w", why: "recorded" });
	expect(shownBaseline(bench.context as never).text).toBe(
		"baseline w (exp:1, draft)",
	);
});

test("one case count, CLI and page: versions tried on so many of all the cases", async () => {
	const bench = project();
	await filled(bench);
	await bench.verb([], { agreed: "go" });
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
