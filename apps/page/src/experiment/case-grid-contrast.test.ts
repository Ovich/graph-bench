// T127 (V2-11): a CaseGrid cell's words read on its fill, 4.5:1 in both themes (the 2026-12-19 prototype), and a fill is
// never left between the two themes' colours: its background has no transition, which a page out of sight (a held tab)
// does not run, keeping the dark fill under light words.
import { expect, test } from "bun:test";

const css = (file: string) => Bun.file(new URL(file, import.meta.url)).text();

/** The theme's tokens, `--name: #rrggbb`. */
async function tokensOf(theme: "light" | "dark"): Promise<Map<string, string>> {
	const block = new RegExp(`\\[data-theme="${theme}"\\] \\{([^}]*)\\}`).exec(
		await css("../theme/tokens.css"),
	)?.[1];
	return new Map(
		[...(block ?? "").matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/g)].map(
			([, name, value]) => [name as string, value as string],
		),
	);
}

const luminance = (hex: string) => {
	const [r, g, b] = [1, 3, 5].map((at) => {
		const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	}) as [number, number, number];
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (one: string, other: string) => {
	const [high, low] = [luminance(one), luminance(other)].sort(
		(a, b) => b - a,
	) as [number, number];
	return (high + 0.05) / (low + 0.05);
};

test("a cell's words read on its fill, 4.5:1, in both themes", async () => {
	for (const theme of ["light", "dark"] as const) {
		const tokens = await tokensOf(theme);
		const on = (ink: string, fill: string) =>
			contrast(tokens.get(ink) ?? "", tokens.get(fill) ?? "");
		expect([theme, on("--ok", "--better-fill") >= 4.5]).toEqual([theme, true]);
		expect([theme, on("--mute", "--plain") >= 4.5]).toEqual([theme, true]);
	}
});

test("a cell's fill follows a theme switch at once: no transition on it", async () => {
	const rule = /\.xp \.ab \{([^}]*)\}/.exec(
		await css("./experiment-page.css"),
	)?.[1];
	expect(rule).toBeDefined();
	expect(rule).not.toContain("transition");
});
