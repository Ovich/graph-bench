/**
 * This file is the entry point for the React app, it sets up the root
 * element and renders the App component to the DOM.
 *
 * It is included in `src/index.html`.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "./shell";
import { applyPreferredTheme } from "./theme";

applyPreferredTheme();
const elem = document.getElementById("root");
if (!elem) throw new Error("index.html has no #root element");
const app = (
	<StrictMode>
		<AppShell />
	</StrictMode>
);

if (import.meta.hot) {
	// With hot module reloading, `import.meta.hot.data` is persisted.
	import.meta.hot.data.root ??= createRoot(elem);
	const root = import.meta.hot.data.root;
	root.render(app);
} else {
	// The hot module reloading API is not available in production.
	createRoot(elem).render(app);
}
