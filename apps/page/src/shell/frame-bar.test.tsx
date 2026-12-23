// The budget in one place only (sequential-testing#D16): the bar over the panes draws it once the bench answered; the
// rail, where its cap stood, says none of it.
import { expect, test } from "bun:test";
import type { InstanceState } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { FrameBar } from "./frame-bar";
import { Rail } from "./rail";

const spending = {
	cap: {
		dollars: 5,
		ok: "five",
		at: "2026-12-18T12:00:00.000Z",
		since: "2026-12-18T12:00:00.000Z",
	},
	spent: { total: 0.38, experiments: 0.3, labs: 0.05, recordings: 0.03 },
	left: 4.62,
};

test("the corner: the budget's line once the bench answered, empty while it reads", () => {
	const html = renderToStaticMarkup(
		<FrameBar benchAnswered spending={spending} project="shop" />,
	);
	expect(html).toContain('data-component="FrameBar"');
	expect(html).toContain('data-component="BudgetLine"');
	expect(html).toContain('aria-label="Budget: $0.38 of $5.00"');
	expect(
		renderToStaticMarkup(
			<FrameBar benchAnswered={false} spending={undefined} project="" />,
		),
	).not.toContain("BudgetLine");
	expect(
		renderToStaticMarkup(
			<FrameBar benchAnswered spending={undefined} project="shop" />,
		),
	).toContain("no cap set");
});

test("the rail says nothing of the budget: it moved to the corner", () => {
	const state = {
		project: { name: "shop" },
		instance: { port: 4999, startedAt: "", version: "" },
		recording: { on: false },
		servers: [],
		notAttached: [],
		runs: [],
		spending,
	} as unknown as InstanceState;
	const html = renderToStaticMarkup(
		<Rail
			state={state}
			disconnected={false}
			theme="light"
			onToggleTheme={() => {}}
			folded={false}
			onFold={() => {}}
			onLabs={false}
			onExperiments={() => {}}
			onCallLabsShown={false}
			onCallLabs={() => {}}
			marks={{}}
			markCauses={{}}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);
	expect(html).toContain("shop");
	for (const gone of ["$0.38", "of $5.00", "Budget", "BudgetLine"])
		expect(html).not.toContain(gone);
});
