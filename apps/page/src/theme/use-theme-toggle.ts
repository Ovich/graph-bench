import { useState } from "react";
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
	const toggleTheme = () => {
		const next: ThemeName = theme === "dark" ? "light" : "dark";
		rememberTheme(next);
		setTheme(next);
	};
	return { theme, toggleTheme };
}
