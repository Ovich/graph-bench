import { useEffect, useState } from "react";
import {
	applyTheme,
	rememberTheme,
	storedTheme,
	systemTheme,
	type ThemeName,
} from "./theme-preference";

/** The top bar's toggle: the current theme and a switch that remembers the other one. */
export function useThemeToggle(): {
	theme: ThemeName;
	toggleTheme: () => void;
} {
	const [theme, setTheme] = useState<ThemeName>(() => {
		const initial = storedTheme() ?? systemTheme();
		applyTheme(initial);
		return initial;
	});
	// Until the person picks one, the toggle follows the system's theme live, so its glyph names the other one (v4-F2).
	useEffect(() => {
		const query = matchMedia("(prefers-color-scheme: dark)");
		const followSystem = () => {
			if (!storedTheme()) setTheme(systemTheme());
		};
		query.addEventListener("change", followSystem);
		return () => query.removeEventListener("change", followSystem);
	}, []);
	const toggleTheme = () => {
		const next: ThemeName = theme === "dark" ? "light" : "dark";
		rememberTheme(next);
		setTheme(next);
	};
	return { theme, toggleTheme };
}
