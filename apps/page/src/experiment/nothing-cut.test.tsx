// T127 (V2-12): at 1920 and 1536 nothing is cut but a long description (AGENTS.md rule 0c): a graph's name in the menu,
// a graph's name in the recorded cases, a Cases line's count words wrap to a second line rather than end in an ellipsis.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CasePool } from "./case-pool";
import { poolAt } from "./experiment.fixture";

const css = (file: string) => Bun.file(new URL(file, import.meta.url)).text();
const ruleOf = (sheet: string, selector: string) =>
	new RegExp(
		`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`,
	).exec(sheet)?.[1] ?? "";

test("a graph's name in the recorded cases wraps, never cut", async () => {
	const html = renderToStaticMarkup(
		<CasePool pool={poolAt(14)} now={Date.parse("2026-12-18T11:00:00.000Z")} />,
	);
	const name = /class="([^"]*)"[^>]*><span class="pool-name/.exec(html)?.[1];
	expect(name).toContain("dg-read");
	expect(ruleOf(await css("./case-pool.css"), ".pool-name code")).toContain(
		"overflow-wrap: anywhere",
	);
});

test("a Cases line's count words wrap, never cut", async () => {
	const sheet = await css("./experiment-page.css");
	expect(ruleOf(sheet, ".xp .cases-h")).not.toContain("white-space: nowrap");
	expect(ruleOf(sheet, ".xp .cases-h > .xp-faint")).not.toContain("ellipsis");
});

test("a graph's name in the menu wraps whole, never cut", async () => {
	const sheet = await css("../shell/app-shell.css");
	for (const part of [".rail .g .gname", ".rail .g .ghead", ".rail .g .gtail"])
		expect([part, ruleOf(sheet, part).includes("ellipsis")]).toEqual([
			part,
			false,
		]);
	// a name breaks at its underscores' <wbr>, inside a word only where one word alone is wider than the rail
	expect(ruleOf(sheet, ".rail .g .gname")).toContain(
		"overflow-wrap: break-word",
	);
});

test("round 2 (V2-12): a version row's stage words across its columns wrap, and a mark is never cut", async () => {
	const sheet = await css("../lib/data-grid/data-grid.css");
	const across = ruleOf(sheet, ".dg-row > .dg-across");
	expect(across).toContain("white-space: normal");
	expect(across).toContain("overflow: visible");
	expect(ruleOf(sheet, ".dg-row > .dg-mark")).toContain("overflow: visible");
});

test("T135-1, T135-2: the rail's project name and home, and the app footer's line, wrap whole, never cut", async () => {
	const sheet = await css("../shell/app-shell.css");
	for (const part of [".rail-project b", ".rail-home", ".srvsum > span"]) {
		const rule = ruleOf(sheet, part);
		expect([part, rule.includes("ellipsis"), rule.includes("nowrap")]).toEqual([
			part,
			false,
			false,
		]);
		expect([part, rule.includes("overflow-wrap: anywhere")]).toEqual([
			part,
			true,
		]);
	}
	expect(ruleOf(sheet, ".rail-project")).not.toMatch(/(^|\s)height: 48px/);
	expect(ruleOf(sheet, ".srvsum")).not.toContain("white-space: nowrap");
	// the footer grows with a second line: no fixed height cuts it off
	expect(ruleOf(sheet, ".rail-foot")).not.toMatch(/(^|\s)height: 34px/);
});

/** The rules of the media block that opens with `query` in a sheet. */
const mediaOf = (sheet: string, query: string) => {
	const at = sheet.indexOf(query);
	if (at < 0) return "";
	let depth = 0;
	for (let end = sheet.indexOf("{", at); end < sheet.length; end++) {
		if (sheet[end] === "{") depth++;
		if (sheet[end] === "}" && --depth === 0) return sheet.slice(at, end);
	}
	return "";
};

test("SH3-6: at a phone's width a tool's bar wraps, its facts a line of their own, never drawn under the pills; the header wraps, its tabs a row of their own", async () => {
	const bar = mediaOf(
		await css("../lib/tool-page/dev-tool/dev-tool.css"),
		"@media (max-width: 600px)",
	);
	expect(bar).toContain("flex-wrap: wrap");
	expect(bar).toMatch(/\.dt-bar > \.facts \{[^}]*flex: 1 0 100%/);
	const shell = await css("../shell/app-shell.css");
	const header = mediaOf(shell, "@media (max-width: 600px)");
	expect(header).toMatch(/\.hd \{[^}]*flex-wrap: wrap[^}]*\}/);
	expect(header).toMatch(/\.hd \{[^}]*height: auto[^}]*\}/);
	expect(mediaOf(shell, "@container hd (max-width: 560px)")).toMatch(
		/\.tabs \{[^}]*flex: 1 0 100%/,
	);
});
