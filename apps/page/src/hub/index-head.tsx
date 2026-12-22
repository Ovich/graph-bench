// The index's head, on every page the index serves: its name, its address, the theme. Away from the list, the name leads
// back to it.
import { useThemeToggle } from "../theme";

export function IndexHead(props: { linksHome?: boolean }) {
	const { theme, toggleTheme } = useThemeToggle();
	return (
		<header className="hubh" data-component="hub-header">
			<b>
				{props.linksHome ? (
					<a className="hubhome" href="/" title="every project on this machine">
						graph-bench
					</a>
				) : (
					"graph-bench"
				)}
			</b>
			<span className="f">{location.host}</span>
			<span className="hubsp" />
			<button
				type="button"
				className="theme"
				title="theme"
				onClick={toggleTheme}
			>
				{theme === "dark" ? "☀" : "☾"}
			</button>
		</header>
	);
}
