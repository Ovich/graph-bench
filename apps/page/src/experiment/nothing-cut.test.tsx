// T127 (V2-12): at 1920 and 1536 nothing is cut but a long description (AGENTS.md rule 0c): a graph's name in the menu,
// a case pool's "From" words, a Cases line's count words wrap to a second line rather than end in an ellipsis.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CasePool } from "./case-pool";
import { poolAt } from "./experiment.fixture";

const css = (file: string) => Bun.file(new URL(file, import.meta.url)).text();
const ruleOf = (sheet: string, selector: string) =>
	new RegExp(
		`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`,
	).exec(sheet)?.[1] ?? "";

test("a case pool's From words wrap, never cut", () => {
	const html = renderToStaticMarkup(
		<CasePool pool={poolAt(14)} now={Date.parse("2026-12-18T11:00:00.000Z")} />,
	);
	const from =
		/<[^>]*class="([^"]*)"[^>]*><span title="app 12 · server 2"/.exec(
			html,
		)?.[1];
	expect(from).toContain("dg-read");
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
	expect(ruleOf(sheet, ".rail .g .gname")).toContain("overflow-wrap: anywhere");
});
