// The index's experiments: every home's read as its records are, with no bench started and nothing written; a home it
// cannot read is left out.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setCap } from "../cost/spending-cap";
import { Records } from "../records";
import { projectsExperiments } from "./experiments";
import { projectsFolder } from "./projects";
import { testHome } from "./test-homes";

test("each project's experiments and budget, its bench off or its folder gone; records of a newer gbench are left out", () => {
	const home = testHome();
	const off = home.project("alpha");
	const gone = home.project("gamma", { gone: true });
	home.project("delta", { newer: true });
	const records = Records.open(off.folder, {
		home: home.userHome,
		clock: () => new Date("2026-12-02T00:00:00Z"),
	});
	setCap(records, 5, "five", "2026-12-01T00:00:00Z");
	records.experiments.add("Warmer?", { versions: ["original"] });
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
					phase: "ended",
					at: "2026-12-02T00:00:00.000Z",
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
	);
});
