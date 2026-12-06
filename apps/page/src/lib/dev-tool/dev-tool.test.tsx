// The dev-tool frame names its header and bar for the tool and gives its rows the filter (one-design#D1, #D13).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DevTool, matchesFilter } from ".";

test("a tool's title line and bar carry <name>-header and <name>-bar, the CLI line copyable", () => {
	const html = renderToStaticMarkup(
		<DevTool
			name="cost"
			header={{
				title: "Cost",
				sub: "per node",
				cli: "gbench show a/r1 --cost",
			}}
			context="a/r1 · 3 calls"
			placeholder="filter nodes and calls"
		>
			{(filter) => <i>{`filter:${filter}`}</i>}
		</DevTool>,
	);
	expect(html).toContain('data-component="cost-header"');
	expect(html).toContain('data-component="cost-bar"');
	expect(html).toContain("$ gbench show a/r1 --cost");
	expect(html).toContain("filter:");
});

test("a tool with no header is its bar alone", () => {
	const html = renderToStaticMarkup(
		<DevTool name="state" context="a/r1" placeholder="filter">
			{() => null}
		</DevTool>,
	);
	expect(html).toContain('data-component="state-bar"');
	expect(html).not.toContain("state-header");
});

test("a row shows when any of its texts holds the filter, case apart", () => {
	expect(matchesFilter("", "x")).toBe(true);
	expect(matchesFilter("JUDGE", "judge_requirements")).toBe(true);
	expect(matchesFilter("zzz", "a", "b")).toBe(false);
});
