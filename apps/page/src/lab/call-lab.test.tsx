// A lab's head (prototype CallLab): its scratch tag a plain tag, never the run view's left-bordered `.wait` (GP1 GUI-17).
import { expect, test } from "bun:test";
import type { LabDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { LabView } from "./call-lab";

test("the scratch tag is a tag of its own tone, never the class that draws a left border", () => {
	const lab = {
		name: "whatif",
		address: "lab:whatif",
		source: { from: "new" },
		created: "2026-12-18T10:00:00.000Z",
		spent: 0,
		variantCount: 1,
		roundCount: 0,
		variants: [],
		rounds: [],
		reads: [],
	} as unknown as LabDetail;
	const html = renderToStaticMarkup(<LabView lab={lab} />);
	expect(html).toMatch(/<span class="lab-tag tone-wait"[^>]*>scratch<\/span>/);
	expect(html).not.toMatch(/class="(?:[^"]* )?wait(?: [^"]*)?"[^>]*>scratch/);
});
