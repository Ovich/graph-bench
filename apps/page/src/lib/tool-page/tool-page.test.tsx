// A ToolPage names its bar and facts for the page, and gives its rows the filter and its pane the opened row (redesign#D6).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { matchesFilter, ToolPage } from ".";

const NAMES = ["plan", "think", "write"];

const pageOf = (opened: string | undefined) =>
	renderToStaticMarkup(
		<ToolPage
			name="cost"
			facts={<b>3 nodes</b>}
			placeholder="Filter nodes"
			items={(filter) => NAMES.filter((name) => matchesFilter(filter, name))}
			keyOf={(name) => name}
			opened={opened}
			onOpen={() => {}}
			pane={{
				label: "the node opened",
				title: (name) => <span>title of {name}</span>,
				body: (name) => <span>body of {name}</span>,
			}}
		>
			{(shown) => <i>{shown.join(",")}</i>}
		</ToolPage>,
	);

test("a page's bar and facts carry <name>-bar and <name>-facts, and no CLI command", () => {
	const html = pageOf(undefined);
	expect(html).toContain('data-component="cost-bar"');
	expect(html).toContain('data-component="cost-facts"');
	expect(html).toContain("3 nodes");
	expect(html).not.toContain("gbench");
	expect(html).not.toContain("cost-header");
	expect(html).toContain("<i>plan,think,write</i>");
	expect(html).not.toContain('data-testid="inspector"');
});

test("the row opened shows its title and body in the pane, the arrows going to its neighbours", () => {
	const html = pageOf("think");
	expect(html).toContain("title of think");
	expect(html).toContain("body of think");
	expect(html).toContain('aria-label="the node opened"');
	expect(html).not.toMatch(/aria-label="previous"[^>]*disabled/);
	expect(pageOf("plan")).toMatch(
		/disabled=""[^>]*aria-label="previous"|aria-label="previous"[^>]*disabled/,
	);
});

test("a row shows when any of its texts holds the filter, case apart", () => {
	expect(matchesFilter("", "x")).toBe(true);
	expect(matchesFilter("JUDGE", "judge_requirements")).toBe(true);
	expect(matchesFilter("zzz", "a", "b")).toBe(false);
	for (const typed of ["offer.screen", "offer › screen", "offer/screen"])
		expect(matchesFilter(typed, "intake › offer › screen")).toBe(true);
});
