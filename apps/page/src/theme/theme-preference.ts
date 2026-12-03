/** The page's theme: the system's (`prefers-color-scheme`) until the person picks one, then theirs, remembered (grounding#D27). */
export type ThemeName = "light" | "dark";

const STORAGE_KEY = "graph-bench.theme";

export function storedTheme(): ThemeName | null {
	const stored = localStorage.getItem(STORAGE_KEY);
	return stored === "light" || stored === "dark" ? stored : null;
}

export function systemTheme(): ThemeName {
	return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyTheme(theme: ThemeName): void {
	document.documentElement.dataset.theme = theme;
}

export function rememberTheme(theme: ThemeName): void {
	localStorage.setItem(STORAGE_KEY, theme);
	applyTheme(theme);
}

/** Applies the remembered theme, else the system's, and follows the system while nothing is remembered. */
export function applyPreferredTheme(): void {
	applyTheme(storedTheme() ?? systemTheme());
	matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
		if (!storedTheme()) applyTheme(systemTheme());
	});
}
