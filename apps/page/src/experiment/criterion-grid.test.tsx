// D2-9: at 1536 a comparison with long question names is read in the narrow form: its "≠" (against the version it was
// built on) is never cut, and the "Confidence interval" header stays over its graph.

import { expect, test } from "bun:test";
import type { ComparisonDetail } from "@graph-bench/contracts";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CaseChoice } from "./case-list";
import { criterionColumnsOf } from "./criterion-grid";
import { detail } from "./experiment.fixture";

const choice = {
	filter: { all: true },
	order: { by: { name: true }, lowestFirst: true },
	onFilter: () => {},
} as unknown as CaseChoice;
const props = {
	detail: detail as ComparisonDetail,
	choice,
	onShow: () => {},
	onBeside: () => {},
};
/** The "≠" button's width (`.xp button.xp-beside`) and a mark cell's padding on each side (`.dg-row > .dg-mark`). */
const BESIDE_BUTTON = 18;
const MARK_PADDING = 5;

for (const form of ["whole", "narrow", "numbered", "tightest"] as const)
	test(`D2-9: ${form}, the "≠" has the room of its button and the mark cell's padding: never cut`, () => {
		const beside = criterionColumnsOf(props, form).find(
			({ key }) => key === "beside",
		);
		expect(beside?.holds).toBe("mark");
		expect(beside?.width).toBeGreaterThanOrEqual(
			BESIDE_BUTTON + 2 * MARK_PADDING,
		);
	});

for (const form of ["whole", "narrow", "numbered"] as const)
	test(`D2-9: ${form}, the interval's column keeps its "Confidence interval" header`, () => {
		const interval = criterionColumnsOf(props, form).find(
			({ key }) => key === "interval",
		);
		// SQ10: its title alone, a mark whose tip says how it reads
		// the head is a node, not an element: rendered as the column renders it, in no wrapper
		expect(
			renderToStaticMarkup(createElement(Fragment, null, interval?.head)),
		).toContain(">Confidence interval</button>");
	});

test("D2-9: with the least room (a pair open), the graph goes without its header: nothing sideways", () => {
	const interval = criterionColumnsOf(props, "tightest").find(
		({ key }) => key === "interval",
	);
	expect(interval?.head).toBeUndefined();
});
