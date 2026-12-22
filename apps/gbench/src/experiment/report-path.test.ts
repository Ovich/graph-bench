// The report stands beside the experiment's file, in the project, whatever folder the bench runs in: a file path kept
// relative (a seeded experiment's) is the project's, never the process's working folder.
import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { reportPathOf, writeReport } from "./report";
import { shopWith } from "./shop.fixture";

test("an experiment whose file is kept relative writes its report into the project, not the working folder", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const experiment = shop.records.experiments.get(1);
	if (!experiment) throw new Error("no experiment");
	const relative = {
		...experiment,
		setup: {
			...experiment.setup,
			file: { ...experiment.setup.file, path: "experiment.yaml" },
		},
	};
	const expected = join(shop.records.project.folder, "experiment.report.md");
	expect(reportPathOf(shop.records, relative)).toBe(expected);
	expect(writeReport(shop.records, relative, undefined)).toBe(expected);
	expect(existsSync(expected)).toBe(true);
	expect(existsSync(join(process.cwd(), "experiment.report.md"))).toBe(false);
});
