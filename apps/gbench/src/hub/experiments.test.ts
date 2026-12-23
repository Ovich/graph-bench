// The index's experiments: every home's read as its records are, with no bench started and nothing written; a home it
// cannot read is left out.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setCap } from "../cost/spending-cap";
import { Records } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { projectsExperiments } from "./experiments";
import { projectsFolder } from "./projects";
import { testHome } from "./test-homes";

test("each project's experiments and budget, its bench off or its folder gone; records of a newer gbench, and of an older one, are left out", () => {
	const home = testHome();
	const off = home.project("alpha");
	const gone = home.project("gamma", { gone: true });
	home.project("delta", { newer: true });
	// an older build's: what experiments it holds are not read, and go once its bench opens them
	const older = home.project("beta");
	const its = Records.open(older.folder, {
		home: home.userHome,
		clock: () => new Date(),
	});
	its.experiments.add("Kinder?", setupOf());
	its.close();
	const raw = new Database(
		join(projectsFolder(home.benchHome), older.key, "records.sqlite"),
	);
	raw.run("UPDATE schema_version SET version = 9");
	raw.close();
	const records = Records.open(off.folder, {
		home: home.userHome,
		clock: () => new Date("2026-12-02T00:00:00Z"),
	});
	setCap(records, 5, "five", "2026-12-01T00:00:00Z");
	records.experiments.add("Warmer?", setupOf());
	records.close();
	const file = join(projectsFolder(home.benchHome), off.key, "records.sqlite");
	const before = readFileSync(file);
	const shown = projectsExperiments(home.benchHome);
	expect(shown).toEqual({
		[off.key]: {
			experiments: [
				{
					n: 1,
					question: "Warmer?",
					phase: "running",
					at: "2026-12-02T00:00:00.000Z",
					// T50: where it stands, on the index too
					stage: {
						kind: "original-replays",
						at: 1,
						words: "original replays · not started",
					},
				},
			],
			budget: { spent: 0, dollars: 5 },
		},
		[gone.key]: { experiments: [] },
	});
	expect(readFileSync(file).equals(before)).toBe(true);
	// asked again, the same is given back without being worked out
	expect(projectsExperiments(home.benchHome)[off.key]).toBe(
		shown[off.key] as (typeof shown)[string],
	); // written by another process (an upgrade that drops them, a bench at work): read anew, never the figure kept (V2-14)
	const writer = new Database(file);
	writer.run("DELETE FROM experiments");
	writer.close();
	expect(projectsExperiments(home.benchHome)[off.key]?.experiments).toEqual([]);
});
