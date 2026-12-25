// The opening page's entry: what the index answers at once for a project whose bench is stopped (prototype index-opening).
import type { OpeningProject } from "@graph-bench/contracts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applyPreferredTheme } from "../theme";
import { OpeningPage } from "./opening-page";

applyPreferredTheme();
const elem = document.getElementById("root");
if (!elem) throw new Error("opening.html has no #root element");
// written into the page by the index: the first paint names the project
const project = JSON.parse(
	document.getElementById("opening")?.textContent ?? "null",
) as OpeningProject;
createRoot(elem).render(
	<StrictMode>
		<OpeningPage project={project} />
	</StrictMode>,
);
