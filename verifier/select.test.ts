import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { flowsOfCatalogue, flowsTouchedBy } from "./select";

const catalogue = [
	"# Flows",
	"",
	"## Format",
	"",
	"```text",
	"## F-<id>: <title>",
	"- **Surfaces:** <source globs, for select.ts>",
	"```",
	"",
	"## F-store-view: the store of a run",
	"",
	"- **Covers:** show --store",
	"- **Surfaces:** `apps/gbench/src/compare/store-view.ts`, `apps/page/src/store/**`",
	"- **Scripted:** none.",
	"",
	"## F-keyboard: a full keyboard walk",
	"",
	"- **Surfaces:** `apps/page/src/lib/data-grid/**`",
	"",
	"## F-nothing: a flow with no surfaces",
	"",
	"- **Surfaces:** none",
].join("\n");

test("reads each flow's id, title and surfaces, skipping the format's template", () => {
	expect(flowsOfCatalogue(catalogue)).toEqual([
		{
			id: "F-store-view",
			title: "the store of a run",
			surfaces: [
				"apps/gbench/src/compare/store-view.ts",
				"apps/page/src/store/**",
			],
		},
		{
			id: "F-keyboard",
			title: "a full keyboard walk",
			surfaces: ["apps/page/src/lib/data-grid/**"],
		},
		{ id: "F-nothing", title: "a flow with no surfaces", surfaces: [] },
	]);
});

test("names the flows whose globs match a changed file, with the files matched", () => {
	const touched = flowsTouchedBy(flowsOfCatalogue(catalogue), [
		"apps/page/src/store/store-diff.tsx",
		"apps/page/src/lib/data-grid/data-grid.css",
		"README.md",
	]);
	expect(
		touched.map(({ flow, changedFiles }) => [flow.id, changedFiles]),
	).toEqual([
		["F-store-view", ["apps/page/src/store/store-diff.tsx"]],
		["F-keyboard", ["apps/page/src/lib/data-grid/data-grid.css"]],
	]);
});

test("a change no surface covers touches no flow", () => {
	expect(
		flowsTouchedBy(flowsOfCatalogue(catalogue), ["docs/parity.md"]),
	).toEqual([]);
});

test("every flow of the shipped catalogue has a unique id, a title and surfaces", () => {
	const flows = flowsOfCatalogue(
		readFileSync(join(import.meta.dir, "FLOWS.md"), "utf8"),
	);
	expect(flows.length).toBeGreaterThan(19);
	for (const flow of flows) expect(flow.surfaces.length).toBeGreaterThan(0);
	expect(new Set(flows.map((flow) => flow.id)).size).toBe(flows.length);
});
