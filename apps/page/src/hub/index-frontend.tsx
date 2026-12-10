// The index's entry (index slice #1242 B2): the second HTML entry the hub serves at http://localhost:4174.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applyPreferredTheme } from "../theme";
import { IndexPage } from "./index-page";

applyPreferredTheme();
const elem = document.getElementById("root");
if (!elem) throw new Error("index.html has no #root element");
createRoot(elem).render(
	<StrictMode>
		<IndexPage />
	</StrictMode>,
);
