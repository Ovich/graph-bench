// D1-10: at a phone's width the Experiments overview goes sideways nowhere: each experiment's line and each graph's cases
// kept stand as a card over lines of their own, every word in the list's width; wider, the grids stand as they did.
import { expect, test } from "bun:test";

const sheetOf = (name: string) =>
	Bun.file(new URL(name, import.meta.url)).text();

/** What a sheet says at a phone's width, its one `max-width: 640px` block. */
async function narrowOf(name: string): Promise<string> {
	const sheet = await sheetOf(name);
	const at = sheet.indexOf("@media (max-width: 640px) {\n\t[data-component");
	expect(at).toBeGreaterThan(-1);
	return sheet.slice(at, sheet.indexOf("\n}", at));
}

const ruleIn = (block: string, selector: string) =>
	new RegExp(
		`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`,
	).exec(block)?.[1] ?? "";

test("an experiment's line at a phone's width: what it asks beside when and how it ended, over its best version and its results, all in the width", async () => {
	const narrow = await narrowOf("./project-list.css");
	const grid = '[data-component="ProjectList"]';
	expect(ruleIn(narrow, grid)).toContain("display: block");
	// the band of names goes: each cell says what it is
	expect(ruleIn(narrow, `${grid} .dg-head`)).toContain("display: none");
	const row = ruleIn(narrow, `${grid} .dg-row:not(.dg-head, .dg-group)`);
	expect(row).toContain("grid-template-columns: auto minmax(0, 1fr) auto");
	expect(row).toContain('"question question at"');
	expect(row).toContain('"question question ended"');
	// SQ10 (D1-10): the main question's chart on a line of its own, the card's whole width
	expect(row).toContain('"chart chart chart"');
	expect(ruleIn(narrow, `${grid} .dg-row > :nth-child(3)`)).toContain(
		"grid-area: chart",
	);
	// the results under them, beside the best version alone: the most room the line has
	expect(row).toContain('"best results results"');
	// the results go over the lines they need, never cut at the edge
	expect(ruleIn(narrow, `${grid} .dg-row > :nth-child(4)`)).toContain(
		"white-space: normal",
	);
});

test("a graph's cases kept at a phone's width: its name and count, where they came from, its tags, how many stale and when, each on a line in the width", async () => {
	const narrow = await narrowOf("./case-pool.css");
	const grid = '[data-component="CasePoolGrid"]';
	expect(ruleIn(narrow, grid)).toContain("display: block");
	expect(ruleIn(narrow, `${grid} .dg-head`)).toContain("display: none");
	const row = ruleIn(narrow, `${grid} .dg-row:not(.dg-head)`);
	expect(row).toContain('"graph kept"');
	expect(row).toContain('"from from"');
	expect(row).toContain('"tags tags"');
	expect(row).toContain('"stale last"');
	// without the band, the numbers say what they count
	expect(narrow).toContain('content: " kept"');
	expect(narrow).toContain('content: " stale"');
	expect(narrow).toContain('content: "last kept "');
});
